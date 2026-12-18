/**
 * Money-free shift facts for employee reports.
 * Clock length uses measureShift. Regular, overtime, and penalty hours are
 * copied from settleTimeline. This module does not price time or reclassify it.
 */
import type { ReportCatalog, ReportCatalogDay, ReportCatalogShift } from '$lib/payroll/report';
import {
	UNITS_PER_DAY,
	formatClock,
	mealUnitsFromLunchMinutes,
	parseClock,
	uspsPayPeriod
} from './clock';
import type { SettledDay, SettledWeek, TimelineRecord } from './earnings';
import { CARRIER_PAY_RULES, ruleFor, type PremiumRule } from './parameters';
import { measureShift } from './shift';

const BLOCKERS = new Set([
	'missing-start',
	'missing-end',
	'invalid-clock',
	'missing-lunch',
	'invalid-lunch',
	'lunch-contradiction',
	'lunch-longer-than-shift',
	'lunch-outside-shift',
	'lunch-timing-unknown',
	'overlapping-shifts',
	'contradictory-attendance',
	'invalid-leave',
	'no-pay-rule',
	'undocumented'
]);

function presentRing(value: string | null | undefined): string | null {
	if (!value || !value.trim()) return null;
	const units = parseClock(value);
	return units === null ? value.trim() : formatClock(units);
}

function elapsedUnits(start: string | null, end: string | null): number | null {
	if (!start || !end) return null;
	const startUnits = parseClock(start);
	const endUnits = parseClock(end);
	if (startUnits === null || endUnits === null) return null;
	const spanEnd = endUnits <= startUnits ? endUnits + UNITS_PER_DAY : endUnits;
	return spanEnd - startUnits;
}

function classified(day: SettledDay): boolean {
	return !day.reasons.some((reason) => BLOCKERS.has(reason));
}

function shiftFacts(
	shift: Extract<TimelineRecord, { kind: 'shift' }>,
	rules: readonly PremiumRule[],
	extraReasons: readonly string[]
): ReportCatalogShift {
	const measurement = measureShift(
		{
			date: shift.date,
			start: shift.start,
			end: shift.end,
			lunchMinutes: shift.lunchMinutes,
			lunchStart: shift.lunchStart
		},
		ruleFor(shift.date, rules)
	);
	const elapsed = elapsedUnits(shift.start, shift.end);
	const meal = shift.lunchMinutes === null ? null : mealUnitsFromLunchMinutes(shift.lunchMinutes);
	const unpaid =
		meal !== null
			? meal
			: elapsed !== null && measurement.paidUnits !== null
				? elapsed - measurement.paidUnits
				: null;
	const reasons = [...new Set([...measurement.reasons, ...extraReasons])];
	const assignment = shift.crossCraft;
	const paid = measurement.paidUnits;
	const partial = assignment?.partialRuralUnits;
	const ruralUnits =
		!assignment || paid === null || extraReasons.length > 0
			? null
			: assignment.scope === 'full'
				? paid
				: assignment.scope === 'partial' &&
					  partial !== null &&
					  partial !== undefined &&
					  Number.isInteger(partial) &&
					  partial > 0 &&
					  partial <= paid
					? partial
					: null;
	return {
		source: 'personally-recorded',
		beginTour: presentRing(shift.start),
		outToLunch: presentRing(shift.lunchStart),
		inFromLunch: null,
		endTour: presentRing(shift.end),
		additionalRings: [],
		elapsedUnits: elapsed,
		unpaidBreakUnits: unpaid,
		netUnits: measurement.paidUnits,
		incomplete: measurement.status !== 'complete' || extraReasons.length > 0,
		reasons,
		note: shift.privateNote?.trim() ? shift.privateNote.trim() : null,
		crossCraft: assignment ? { ruralUnits, note: assignment.notes?.trim() || null } : null
	};
}

function sumKnown(values: readonly (number | null)[]): number | null {
	if (values.length === 0) return null;
	let total = 0;
	for (const value of values) {
		if (value === null) return null;
		total += value;
	}
	return total;
}

export function buildReportCatalog(
	records: readonly TimelineRecord[],
	settledWeeks: readonly SettledWeek[],
	rules: readonly PremiumRule[] = CARRIER_PAY_RULES
): ReportCatalog {
	const byDate = new Map<string, TimelineRecord[]>();
	for (const record of records) {
		const list = byDate.get(record.date);
		if (list) list.push(record);
		else byDate.set(record.date, [record]);
	}

	const days: ReportCatalogDay[] = [];
	const weeks: ReportCatalog['weeks'] = [];
	const limitations = new Set<string>();

	for (const week of settledWeeks) {
		const period = uspsPayPeriod(week.weekStart);
		let running = 0;
		let sawNet = false;
		const weekDays = [...week.days].sort((left, right) => left.date.localeCompare(right.date));
		const grouped = new Map<string, SettledDay[]>();
		for (const day of weekDays) {
			const list = grouped.get(day.date);
			if (list) list.push(day);
			else grouped.set(day.date, [day]);
		}

		for (const [date, settled] of grouped) {
			const source = byDate.get(date) ?? [];
			const shifts = source.filter(
				(record): record is Extract<TimelineRecord, { kind: 'shift' }> => record.kind === 'shift'
			);
			const leave = source.some((record) => record.kind === 'paid-leave');
			if (leave && shifts.length > 0) {
				limitations.add(
					'On mixed work and leave days, the service-week paid-hour total includes leave. Tour hours contain only clock-ring work.'
				);
			}
			const nonWorking =
				source.length > 0 && source.every((record) => record.kind === 'non-working');
			const extra = [
				...new Set(
					settled.flatMap((day) => day.reasons.filter((reason) => reason === 'overlapping-shifts'))
				)
			];
			const facts = [...shifts]
				.sort(
					(left, right) =>
						(parseClock(left.start ?? '') ?? 9999) - (parseClock(right.start ?? '') ?? 9999)
				)
				.map((shift) => shiftFacts(shift, rules, extra));
			const engineClassified = settled.some((day) => classified(day) && (day.paidUnits ?? 0) > 0);
			const blocked = settled.some((day) => !classified(day));
			let hoursSource: ReportCatalogDay['hoursSource'] = 'unavailable';
			if (shifts.length > 0 && !blocked && facts.every((shift) => !shift.incomplete)) {
				hoursSource = 'clock-rings';
			} else if (shifts.length > 0) {
				hoursSource = 'unavailable';
				if (leave && engineClassified) {
					limitations.add(
						'A day with both an incomplete tour and paid leave keeps the tour unclassified. Leave hours remain in the service-week total from the payroll engine.'
					);
				}
			} else if (leave && engineClassified) {
				hoursSource = 'paid-leave';
			} else if (nonWorking) {
				hoursSource = 'non-working';
			}

			const classification =
				hoursSource === 'clock-rings' || hoursSource === 'paid-leave'
					? settled
							.filter((day) => classified(day))
							.reduce(
								(total, day) => ({
									regularUnits: total.regularUnits + day.categories.straight,
									overtimeUnits: total.overtimeUnits + day.categories.overtime,
									penaltyUnits: total.penaltyUnits + day.categories.penalty,
									extendedUnits: total.extendedUnits + day.categories.extended
								}),
								{ regularUnits: 0, overtimeUnits: 0, penaltyUnits: 0, extendedUnits: 0 }
							)
					: null;

			const shiftNet = sumKnown(facts.map((shift) => shift.netUnits));
			const leaveRecords = source.filter(
				(record): record is Extract<TimelineRecord, { kind: 'paid-leave' }> =>
					record.kind === 'paid-leave'
			);
			const leaveUnits = leaveRecords.every(
				(record) => Number.isInteger(record.paidUnits) && record.paidUnits >= 0
			)
				? leaveRecords.reduce((sum, record) => sum + record.paidUnits, 0)
				: null;
			const netUnits =
				hoursSource === 'non-working'
					? 0
					: hoursSource === 'paid-leave'
						? leaveUnits
						: shiftNet !== null && leave && leaveUnits !== null && engineClassified
							? shiftNet + leaveUnits
							: shiftNet;
			if (netUnits !== null && hoursSource !== 'non-working') {
				running += netUnits;
				sawNet = true;
			}
			days.push({
				date,
				weekStart: week.weekStart,
				weekEnd: week.weekEnd,
				payPeriodYear: period.year,
				payPeriod: period.payPeriod,
				payPeriodWeek: period.week,
				routeLabel: null,
				hoursSource,
				shifts: facts,
				classification,
				netUnits,
				weeklyCumulativeUnits:
					netUnits !== null && sawNet && hoursSource !== 'non-working' ? running : null,
				dailyCumulativeUnits: hoursSource === 'clock-rings' ? shiftNet : netUnits
			});
		}

		const partial = weekDays.some((day) => !classified(day) && day.reasons.length > 0);
		const anyClassified = days.some(
			(day) => day.weekStart === week.weekStart && day.classification !== null
		);
		weeks.push({
			weekStart: week.weekStart,
			weekEnd: week.weekEnd,
			payPeriodYear: period.year,
			payPeriod: period.payPeriod,
			payPeriodWeek: period.week,
			classification: anyClassified
				? {
						regularUnits: week.categories.straight,
						overtimeUnits: week.categories.overtime,
						penaltyUnits: week.categories.penalty,
						extendedUnits: week.categories.extended
					}
				: null,
			netUnits: (() => {
				const known = days.filter(
					(day) =>
						day.weekStart === week.weekStart &&
						day.netUnits !== null &&
						day.hoursSource !== 'non-working'
				);
				if (known.length === 0) return null;
				return known.reduce((sum, day) => sum + (day.netUnits ?? 0), 0);
			})(),
			partial,
			decemberPenaltyExcluded: weekDays.some((day) => day.date.slice(5, 7) === '12')
		});
	}

	days.sort((left, right) => left.date.localeCompare(right.date));
	return { days, weeks, limitations: [...limitations] };
}
