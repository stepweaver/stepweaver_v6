import type { CategoryUnits, TimelineRecord } from './earnings';
import type { EarningsProjection } from './project';
import { addCalendarDays } from '$lib/journal/mileage';
import { formatClock, parseClock, serviceWeekEnd, serviceWeekStart, uspsPayPeriod } from './clock';
import { roundDiv } from './parameters';

export type ChartPoint = {
	id: string;
	label: string;
	cents: number;
	amount: string;
};

export type PayrollView = {
	annual: string | null;
	weeklyAverage: string | null;
	monthlyAverage: string | null;
	cumulative: string | null;
	weeklyHours: string | null;
	rollingAnnual: string | null;
	rollingNote: string;
	yearForecast: string | null;
	completedWeeks: number;
	change: string | null;
	direction: 'up' | 'down' | 'flat' | null;
	verifiedGross: string;
	estimatedGross: string;
	composition: string;
	currentWeek: {
		label: string;
		gross: string | null;
		hours: string | null;
		note: string;
		categories: { label: string; hours: string }[];
	} | null;
	weeklyChart: {
		id: string;
		label: string;
		grossCents: number;
		averageCents: number;
		gross: string;
		average: string;
	}[];
	annualChart: ChartPoint[];
	excludedNote: string | null;
	rateNote: string | null;
	official: {
		weeks: number;
		gross: string;
		net: string;
		workingHours: string;
		straightHours: string;
		overtimeHours: string;
		penaltyHours: string;
		sundayHours: string;
		nightHours: string;
		flsa: string;
		annualized: string | null;
		rolling: string | null;
	} | null;
	reconciliationNote: string | null;
	ruleNote: string | null;
	paySettings: {
		intro: string;
		rule: string | null;
		rates: {
			name: string;
			effective: string;
			payStep: string;
			hourly: string;
			baseHourly: string | null;
			night: string;
			annual: string | null;
			notes: string;
			baseline: boolean;
		}[];
	};
	amazon: {
		assignments: number;
		hours: string | null;
		average: string | null;
		gross: string | null;
		note: string;
	};
	weeklyDashboard: {
		serviceWeekStart: string;
		serviceWeekEnd: string;
		serviceWeekNumber: number;
		payPeriodNumber: number;
		payPeriodWeek: 1 | 2;
		selectedIsCurrent: boolean;
		weekHours: string | null;
		weekGross: string | null;
		payPeriodGross: string | null;
		thresholds: {
			progressUnits: number;
			next: { label: string; remaining: string } | null;
			decemberPenaltyExcluded: boolean;
		};
		days: {
			date: string;
			label: string;
			start: string | null;
			end: string | null;
			lunchMinutes: number | null;
			workedHours: string | null;
			cumulativeHours: string | null;
			gross: string | null;
			reasons: string[];
			verified: boolean;
		}[];
		totals: { label: string; hours: string }[];
	};
};

const REASONS: Record<string, string> = {
	'missing-date': 'a row has no usable date',
	'missing-start': 'a start time is blank',
	'missing-end': 'an end time is blank',
	'invalid-clock': 'a clock ring is not USPS decimal (10.02) or HH:mm',
	'missing-lunch': 'lunch minutes are blank',
	'invalid-lunch': 'lunch minutes are not a whole number',
	'lunch-contradiction': 'a lunch start has no lunch length',
	'lunch-longer-than-shift': 'lunch is longer than the shift',
	'lunch-outside-shift': 'lunch falls outside the shift',
	'lunch-timing-unknown': 'lunch timing could change a premium',
	'overlapping-shifts': 'two shifts overlap',
	'contradictory-attendance': 'a day is marked both worked and off',
	'invalid-leave': 'paid leave hours are not usable',
	'no-pay-rule': 'no pay rule covers a date',
	'rate-unconfigured': 'no hourly rate covers a date',
	undocumented: 'the week is not documented'
};

export function formatCents(cents: number): string {
	const negative = cents < 0;
	const absolute = Math.abs(cents);
	const dollars = Math.floor(absolute / 100);
	const remainder = String(absolute % 100).padStart(2, '0');
	const grouped = String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
	return `${negative ? '-' : ''}$${grouped}.${remainder}`;
}

export function formatUnits(units: number): string {
	const negative = units < 0;
	const absolute = Math.abs(units);
	const hours = Math.floor(absolute / 100);
	const hundredths = String(absolute % 100).padStart(2, '0');
	return `${negative ? '-' : ''}${hours}.${hundredths}`;
}

function reasonText(reasons: readonly string[]): string {
	const unique = [...new Set(reasons.map((reason) => REASONS[reason] ?? reason))];
	if (unique.length === 0) return '';
	return unique.join('; ');
}

function categories(units: CategoryUnits): { label: string; hours: string }[] {
	const rows: [string, number][] = [
		['Straight', units.straight],
		['Overtime', units.overtime],
		['Penalty', units.penalty],
		['Past 12 or 60', units.extended],
		['Sunday premium', units.sunday],
		['Night differential', units.night],
		['Christmas worked', units.christmas]
	];
	return rows
		.filter(([, value]) => value > 0)
		.map(([label, value]) => ({
			label,
			hours: formatUnits(value)
		}));
}

function weekIndex(weekStart: string): number {
	const year = Number(weekStart.slice(0, 4));
	const jan1 = `${year}-01-01`;
	const firstServiceWeek = serviceWeekStart(jan1);
	const dayMs = 86_400_000;
	const delta =
		(new Date(`${weekStart}T00:00:00Z`).getTime() - new Date(`${firstServiceWeek}T00:00:00Z`).getTime()) /
		dayMs;
	return Math.floor(delta / 7) + 1;
}

/** Shows a ring as a LiteBlue decimal. Passes through 'multi' and anything unparseable. */
function presentClockRing(raw: string | null): string | null {
	if (raw === null || raw === 'multi') return raw;
	const units = parseClock(raw);
	return units === null ? raw : formatClock(units);
}

function dayLabel(date: string): string {
	const weekday = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
		weekday: 'short',
		timeZone: 'UTC'
	});
	return `${weekday} ${date.slice(5)}`;
}

export function presentProjection(
	projection: EarningsProjection,
	selectedWeekInput?: string,
	records: readonly TimelineRecord[] = []
): PayrollView {
	const change = projection.projectionChangeCents;
	const direction = change === null ? null : change > 0 ? 'up' : change < 0 ? 'down' : 'flat';
	const current = projection.currentWeek;
	const currentReasons = current ? reasonText(current.reasons) : '';
	const excluded = projection.excludedWeeks.length;
	const selectedStart = serviceWeekStart(
		selectedWeekInput ?? projection.currentWeek?.weekStart ?? projection.settledWeeks.at(-1)?.weekStart ?? '2026-01-03'
	);
	const selectedEnd = serviceWeekEnd(selectedStart);
	const selected =
		projection.settledWeeks.find((week) => week.weekStart === selectedStart) ??
		({
			weekStart: selectedStart,
			weekEnd: selectedEnd,
			role: selectedStart > (projection.currentWeek?.weekStart ?? selectedStart) ? 'future' : 'completed',
			included: false,
			source: null,
			reasons: ['undocumented'],
			paidUnits: null,
			grossCents: null,
			verifiedCents: 0,
			estimatedCents: 0,
			categories: { straight: 0, overtime: 0, penalty: 0, extended: 0, sunday: 0, night: 0, christmas: 0 },
			days: [],
			amazon: { assignments: 0, knownShifts: 0, paidUnits: 0, grossCents: 0 }
		} as const);
	const dayByDate = new Map(selected.days.map((day) => [day.date, day]));
	const sourceByDate = new Map<string, TimelineRecord[]>();
	for (const record of records) {
		const current = sourceByDate.get(record.date);
		if (current) current.push(record);
		else sourceByDate.set(record.date, [record]);
	}
	const days = [];
	let running = 0;
	for (let offset = 0; offset < 7; offset += 1) {
		const date = addCalendarDays(selectedStart, offset);
		const day = dayByDate.get(date) ?? null;
		const source = sourceByDate.get(date) ?? [];
		const shifts = source.filter((entry): entry is Extract<TimelineRecord, { kind: 'shift' }> => entry.kind === 'shift');
		const start = shifts.length === 1 ? shifts[0].start : shifts.length > 1 ? 'multi' : null;
		const end = shifts.length === 1 ? shifts[0].end : shifts.length > 1 ? 'multi' : null;
		const lunchMinutes =
			shifts.length === 1
				? shifts[0].lunchMinutes
				: shifts.length > 1
					? shifts.reduce((sum, shift) => sum + (shift.lunchMinutes ?? 0), 0)
					: null;
		const units = day?.paidUnits ?? null;
		if (units !== null) running += units;
		days.push({
			date,
			label: dayLabel(date),
			start: presentClockRing(start),
			end: presentClockRing(end),
			lunchMinutes,
			workedHours: units === null ? null : formatUnits(units),
			cumulativeHours: units === null ? null : formatUnits(running),
			gross: day?.grossCents === null || day?.grossCents === undefined ? null : formatCents(day.grossCents),
			reasons: day?.reasons ?? ['undocumented'],
			verified: day?.verified ?? false
		});
	}
	const selectedPeriod = uspsPayPeriod(selectedStart);
	const payPeriodWeeks = projection.history.filter((week) => {
		const period = uspsPayPeriod(week.weekStart);
		return period.year === selectedPeriod.year && period.payPeriod === selectedPeriod.payPeriod;
	});
	const payPeriodGross = payPeriodWeeks.reduce((sum, week) => sum + week.grossCents, 0);
	const thresholds = [4000, 5600, 6000];
	const nextThreshold = thresholds.find((value) => (selected.paidUnits ?? 0) < value);
	const decemberPenaltyExcluded = selectedStart.slice(5, 7) === '12';
	return {
		annual:
			projection.projectedAnnualGrossCents === null
				? null
				: formatCents(projection.projectedAnnualGrossCents),
		weeklyAverage:
			projection.averageWeeklyGrossCents === null
				? null
				: formatCents(projection.averageWeeklyGrossCents),
		monthlyAverage:
			projection.averageMonthlyGrossCents === null
				? null
				: formatCents(projection.averageMonthlyGrossCents),
		cumulative:
			projection.cumulativeGrossCents === null
				? null
				: formatCents(projection.cumulativeGrossCents),
		weeklyHours:
			projection.averageWeeklyUnits === null ? null : formatUnits(projection.averageWeeklyUnits),
		rollingAnnual:
			projection.rollingEightWeekAnnualCents === null
				? null
				: formatCents(projection.rollingEightWeekAnnualCents),
		rollingNote:
			projection.rollingEightWeekAnnualCents === null
				? 'The rolling figure waits until eight finished weeks are documented.'
				: 'Last eight finished weeks, annualized.',
		yearForecast:
			projection.calendarYearForecastCents === null
				? null
				: formatCents(projection.calendarYearForecastCents),
		completedWeeks: projection.completedWeeks,
		change: change === null ? null : formatCents(change),
		direction,
		verifiedGross: formatCents(projection.verifiedGrossCents),
		estimatedGross: formatCents(projection.estimatedGrossCents),
		composition:
			projection.verifiedGrossCents > 0 && projection.estimatedGrossCents > 0
				? 'Finished weeks mix reconciled amounts and clock-ring estimates.'
				: projection.verifiedGrossCents > 0
					? 'Finished weeks use reconciled amounts. The annual figure is still a projection.'
					: 'Finished weeks are estimated from clock rings.',
		currentWeek: current
			? {
					label: `${current.weekStart} – ${current.weekEnd}`,
					gross: current.grossCents === null ? null : formatCents(current.grossCents),
					hours: current.paidUnits === null ? null : formatUnits(current.paidUnits),
					note: currentReasons
						? `Still open. ${currentReasons}. Incomplete days are omitted, not counted as zero.`
						: 'Still open. This week is not inside the annual average.',
					categories: categories(current.categories)
				}
			: null,
		weeklyChart: projection.history.map((week) => ({
			id: week.weekEnd,
			label: week.weekEnd.slice(5),
			grossCents: week.grossCents,
			averageCents: week.averageWeeklyCents,
			gross: formatCents(week.grossCents),
			average: formatCents(week.averageWeeklyCents)
		})),
		annualChart: projection.history.map((week) => ({
			id: week.weekEnd,
			label: week.weekEnd.slice(5),
			cents: week.projectedAnnualCents,
			amount: formatCents(week.projectedAnnualCents)
		})),
		excludedNote:
			excluded === 0
				? null
				: `${excluded} finished ${excluded === 1 ? 'week was' : 'weeks were'} left out. Missing rings and unresolved lunches are not treated as zero.`,
		rateNote: projection.excludedWeeks.some((week) => week.reasons.includes('rate-unconfigured'))
			? 'Some weeks have no hourly rate, so their dollars were not estimated.'
			: null,
		official: projection.official
			? {
					weeks: projection.official.weeks,
					gross: formatCents(projection.official.grossCents),
					net: formatCents(projection.official.netCents),
					workingHours: formatUnits(projection.official.workingUnits),
					straightHours: formatUnits(projection.official.straightUnits),
					overtimeHours: formatUnits(projection.official.overtimeUnits),
					penaltyHours: formatUnits(projection.official.penaltyUnits),
					sundayHours: formatUnits(projection.official.sundayUnits),
					nightHours: formatUnits(projection.official.nightUnits),
					flsa: formatCents(projection.official.flsaCents),
					annualized:
						projection.official.annualizedGrossCents === null
							? null
							: formatCents(projection.official.annualizedGrossCents),
					rolling:
						projection.official.rollingEightWeekAnnualCents === null
							? null
							: formatCents(projection.official.rollingEightWeekAnnualCents)
				}
			: null,
		reconciliationNote:
			projection.overlapWeeks === 0
				? null
				: projection.hourlyMismatches === 0
					? 'Clock rings overlap statement weeks. The hourly estimate matches those statements, and FLSA stays on the statement.'
					: `${projection.hourlyMismatches} overlapping ${projection.hourlyMismatches === 1 ? 'week differs' : 'weeks differ'} from the clock-ring estimate. The statement amount is the one in the average.`,
		ruleNote:
			projection.extendedOvertimeValidated === false
				? 'Hours past 12 in a day or 60 in a week use the 2.5 rate from Article 8.4.G. The imported statements have no such line, so that rate is not validated here.'
				: null,
		paySettings: presentPaySettings(projection),
		amazon: presentAmazon(projection.amazon),
		weeklyDashboard: {
			serviceWeekStart: selectedStart,
			serviceWeekEnd: selectedEnd,
			serviceWeekNumber: weekIndex(selectedStart),
			payPeriodNumber: selectedPeriod.payPeriod,
			payPeriodWeek: selectedPeriod.week,
			selectedIsCurrent: projection.currentWeek?.weekStart === selectedStart,
			weekHours: selected.paidUnits === null ? null : formatUnits(selected.paidUnits),
			weekGross: selected.grossCents === null ? null : formatCents(selected.grossCents),
			payPeriodGross: payPeriodWeeks.length === 0 ? null : formatCents(payPeriodGross),
			thresholds: {
				progressUnits: selected.paidUnits ?? 0,
				next:
					nextThreshold === undefined
						? null
						: { label: `${formatUnits(nextThreshold)} hours`, remaining: formatUnits(nextThreshold - (selected.paidUnits ?? 0)) },
				decemberPenaltyExcluded
			},
			days,
			totals: categories(selected.categories)
		}
	};
}

function presentPaySettings(projection: EarningsProjection): PayrollView['paySettings'] {
	const rates = projection.payRates;
	const split = rates.some(
		(rate) =>
			rate.annualSalaryCents !== undefined && rate.annualSalaryCents !== rate.hourlyCents * 2080
	);
	const intro =
		projection.rateOrigin === 'notion'
			? 'Read from the private Carrier Pay Rates database. The form adds a new effective date and leaves older rows in place.'
			: projection.rateOrigin === 'fixture'
				? 'Synthetic fixture rates.'
				: projection.rateOrigin === 'history'
					? 'Rates travel with the private earnings history and stay off the repository.'
					: rates.length > 0
						? 'Read from the private rate table on the server.'
						: 'No hourly rate is configured. Hours can still be classified. Dollars stay unset.';
	return {
		intro,
		rule: split
			? 'Straight time uses the posted PTF hourly rate. Overtime, penalty, and Sunday premium divide the full-time annual salary by 2,080 and round the line total, not the hourly premium. Work on December 25 adds half the straight-time rate for up to 8.00 hours. Other holidays do not add holiday-worked pay.'
			: null,
		rates: [...rates]
			.sort((left, right) => left.effective.localeCompare(right.effective))
			.map((rate) => {
				const exactBase =
					rate.annualSalaryCents !== undefined && rate.annualSalaryCents % 2080 === 0
						? rate.annualSalaryCents / 2080
						: null;
				return {
					name: rate.name || 'Pay rate',
					effective: rate.effective,
					payStep: rate.payStep || '',
					hourly: formatCents(rate.hourlyCents),
					baseHourly:
						exactBase !== null && exactBase !== rate.hourlyCents ? formatCents(exactBase) : null,
					night: formatCents(rate.nightDifferentialCents),
					annual: rate.annualSalaryCents === undefined ? null : formatCents(rate.annualSalaryCents),
					notes: rate.notes ?? '',
					baseline: rate.payPeriodBaseline === true
				};
			})
	};
}

function presentAmazon(amazon: EarningsProjection['amazon']): PayrollView['amazon'] {
	const hoursKnown = amazon.knownShifts > 0;
	const omitted = amazon.assignments - amazon.knownShifts;
	const grossWithheld = amazon.grossCents === null;
	let note =
		'Amazon delivery is the type of work. It does not decide Sunday premium. Sunday premium follows the calendar and the clock. A new Sunday entry can start checked, and that check can be cleared. Older Sundays stay off unless the log says Amazon.';
	if (amazon.assignments === 0) {
		note = `${note} No Amazon assignments are marked.`;
	} else if (omitted > 0 || grossWithheld) {
		note =
			`${note} ${omitted > 0 ? 'Assignments with an unknown length were left out of the hours.' : ''} ${grossWithheld ? 'Estimated earnings are withheld until every Amazon assignment can be priced.' : ''}`.trim();
	}
	const noAssignments = amazon.assignments === 0;
	return {
		assignments: amazon.assignments,
		hours: noAssignments ? formatUnits(0) : hoursKnown ? formatUnits(amazon.paidUnits) : null,
		average: noAssignments
			? formatUnits(0)
			: amazon.knownShifts > 0
				? formatUnits(roundDiv(amazon.paidUnits, amazon.knownShifts))
				: null,
		gross: amazon.grossCents === null ? null : formatCents(amazon.grossCents),
		note: note.replace(/\s+/g, ' ').trim()
	};
}
