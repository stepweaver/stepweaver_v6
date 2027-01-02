import { buildPayAudit, type AuditPeriod } from './audit';
import { daysInclusive, serviceWeekStart } from './clock';
import {
	emptyAmazonTally,
	settleTimeline,
	type AmazonTally,
	type SettledWeek,
	type TimelineRecord
} from './earnings';
import {
	officialWeeks,
	summarizeOfficial,
	type OfficialPayroll,
	type OfficialSummary,
	type OfficialWeek
} from './history';
import { roundDiv, type PayrollSchedule, type RateEntry } from './parameters';

export type WeekPoint = {
	weekStart: string;
	weekEnd: string;
	grossCents: number;
	paidUnits: number;
	workedUnits: number;
	source: 'verified' | 'estimated';
	projectedAnnualCents: number;
	averageWeeklyCents: number;
	reconciliation?: {
		reportedHourlyCents: number;
		expectedCents: number | null;
		hourlyDeltaCents: number | null;
	};
};

export type EarningsProjection = {
	audit: AuditPeriod[];
	completedWeeks: number;
	cumulativeGrossCents: number | null;
	verifiedGrossCents: number;
	estimatedGrossCents: number;
	averageWeeklyGrossCents: number | null;
	averageWeeklyUnits: number | null;
	averageMonthlyGrossCents: number | null;
	projectedAnnualGrossCents: number | null;
	rollingEightWeekAnnualCents: number | null;
	calendarYearForecastCents: number | null;
	projectionChangeCents: number | null;
	currentWeek: SettledWeek | null;
	settledWeeks: SettledWeek[];
	history: WeekPoint[];
	excludedWeeks: { weekStart: string; reasons: string[] }[];
	amazon: AmazonTally;
	payRates: readonly RateEntry[];
	rateOrigin: 'notion' | 'table' | 'fixture' | 'history';
	official: OfficialSummary | null;
	overlapWeeks: number;
	hourlyMismatches: number;
	extendedOvertimeValidated: boolean | null;
};

function mergeAmazon(left: AmazonTally, right: AmazonTally): AmazonTally {
	return {
		assignments: left.assignments + right.assignments,
		knownShifts: left.knownShifts + right.knownShifts,
		paidUnits: left.paidUnits + right.paidUnits,
		grossCents:
			left.grossCents === null || right.grossCents === null
				? null
				: left.grossCents + right.grossCents
	};
}

function includedWeek(week: SettledWeek): week is SettledWeek & {
	grossCents: number;
	paidUnits: number;
	workedUnits: number;
	source: 'verified' | 'estimated';
} {
	return (
		week.included &&
		week.grossCents !== null &&
		week.paidUnits !== null &&
		week.workedUnits !== null &&
		(week.source === 'verified' || week.source === 'estimated')
	);
}

/**
 * Annual figures use finished Saturday–Friday weeks only.
 * The open week is returned separately and is not inside the average.
 * A week with no rows is absent, not a zero. An incomplete clock ring
 * removes that week from the average instead of counting the gap as unpaid.
 */
function reportedRow(
	week: OfficialWeek,
	clock: SettledWeek | undefined
): {
	grossCents: number;
	paidUnits: number;
	workedUnits: number;
	reconciliation?: WeekPoint['reconciliation'];
} {
	const reportedHourlyCents = week.grossCents - week.flsaCents;
	if (!clock)
		return {
			grossCents: week.grossCents,
			paidUnits: week.workingUnits,
			workedUnits: week.workingUnits
		};
	const expectedCents = includedWeek(clock) ? clock.grossCents : null;
	return {
		grossCents: week.grossCents,
		paidUnits: week.workingUnits,
		workedUnits: week.workingUnits,
		reconciliation: {
			reportedHourlyCents,
			expectedCents,
			hourlyDeltaCents: expectedCents === null ? null : reportedHourlyCents - expectedCents
		}
	};
}

export function projectEarnings(
	records: readonly TimelineRecord[],
	today: string,
	schedule: PayrollSchedule,
	official: OfficialPayroll | null = null
): EarningsProjection {
	const weeks = settleTimeline(records, today, schedule);
	const clockByStart = new Map(weeks.map((week) => [week.weekStart, week]));
	const reported = official ? officialWeeks(official) : [];
	const reportedByStart = new Map(reported.map((week) => [week.weekStart, week]));
	const included = weeks
		.filter(includedWeek)
		.filter((week) => !reportedByStart.has(week.weekStart));
	const history: WeekPoint[] = [];
	let gross = 0;
	let units = 0;
	let verifiedGrossCents = 0;
	let estimatedGrossCents = 0;

	type MergedWeek = Omit<WeekPoint, 'projectedAnnualCents' | 'averageWeeklyCents'>;
	const merged: MergedWeek[] = [
		...reported.map((week): MergedWeek => {
			const row = reportedRow(week, clockByStart.get(week.weekStart));
			return {
				weekStart: week.weekStart,
				weekEnd: week.weekEnd,
				grossCents: row.grossCents,
				paidUnits: row.paidUnits,
				workedUnits: row.workedUnits,
				source: 'verified',
				...(row.reconciliation ? { reconciliation: row.reconciliation } : {})
			};
		}),
		...included.map((week): MergedWeek => ({
			weekStart: week.weekStart,
			weekEnd: week.weekEnd,
			grossCents: week.grossCents,
			paidUnits: week.paidUnits,
			workedUnits: week.workedUnits,
			source: week.source
		}))
	].sort((left, right) => left.weekStart.localeCompare(right.weekStart));

	for (const week of merged) {
		gross += week.grossCents;
		units += week.workedUnits;
		if (week.source === 'verified') verifiedGrossCents += week.grossCents;
		else estimatedGrossCents += week.grossCents;
		const count = history.length + 1;
		history.push({
			...week,
			projectedAnnualCents: roundDiv(gross * 52, count),
			averageWeeklyCents: roundDiv(gross, count)
		});
	}

	const completedWeeks = history.length;
	const projectedAnnualGrossCents =
		completedWeeks === 0 ? null : history[completedWeeks - 1].projectedAnnualCents;
	const averageWeeklyGrossCents =
		completedWeeks === 0 ? null : history[completedWeeks - 1].averageWeeklyCents;
	const previous = completedWeeks >= 2 ? history[completedWeeks - 2] : null;
	const latest = completedWeeks >= 1 ? history[completedWeeks - 1] : null;
	const rolling =
		completedWeeks >= 8
			? roundDiv(history.slice(-8).reduce((sum, week) => sum + week.grossCents, 0) * 52, 8)
			: null;

	const year = today.slice(0, 4);
	let yearToDate = 0;
	for (const week of history) {
		if (week.weekStart.startsWith(year) && week.weekEnd.startsWith(year)) {
			yearToDate += week.grossCents;
			continue;
		}
		const clock = clockByStart.get(week.weekStart);
		if (!clock) continue;
		for (const day of clock.days) {
			if (day.date.startsWith(year) && day.grossCents !== null) yearToDate += day.grossCents;
		}
	}
	const currentStart = serviceWeekStart(today);
	const yearStart = `${year}-01-01`;
	const yearEnd = `${year}-12-31`;
	const remainingStart = currentStart < yearStart ? yearStart : currentStart;
	const remainingDays = remainingStart > yearEnd ? 0 : daysInclusive(remainingStart, yearEnd);
	const calendarYearForecastCents =
		averageWeeklyGrossCents === null
			? null
			: yearToDate + roundDiv(averageWeeklyGrossCents * remainingDays, 7);

	return {
		audit: buildPayAudit(weeks, official),
		completedWeeks,
		cumulativeGrossCents: completedWeeks === 0 ? null : gross,
		verifiedGrossCents,
		estimatedGrossCents,
		averageWeeklyGrossCents,
		averageWeeklyUnits: completedWeeks === 0 ? null : roundDiv(units, completedWeeks),
		averageMonthlyGrossCents:
			projectedAnnualGrossCents === null ? null : roundDiv(projectedAnnualGrossCents, 12),
		projectedAnnualGrossCents,
		rollingEightWeekAnnualCents: rolling,
		calendarYearForecastCents,
		projectionChangeCents:
			latest && previous ? latest.projectedAnnualCents - previous.projectedAnnualCents : null,
		currentWeek:
			weeks.find((week) => week.role === 'current' && !reportedByStart.has(week.weekStart)) ?? null,
		settledWeeks: weeks,
		history,
		excludedWeeks: weeks
			.filter(
				(week) =>
					week.role === 'completed' && !week.included && !reportedByStart.has(week.weekStart)
			)
			.map((week) => ({ weekStart: week.weekStart, reasons: week.reasons })),
		amazon: weeks.reduce((total, week) => mergeAmazon(total, week.amazon), emptyAmazonTally()),
		payRates: schedule.rates,
		rateOrigin: schedule.origin ?? 'table',
		official: official ? summarizeOfficial(official) : null,
		overlapWeeks: history.filter((week) => week.reconciliation).length,
		hourlyMismatches: history.filter(
			(week) =>
				week.reconciliation?.hourlyDeltaCents !== undefined &&
				week.reconciliation.hourlyDeltaCents !== 0 &&
				week.reconciliation.hourlyDeltaCents !== null
		).length,
		extendedOvertimeValidated: official ? official.extendedOvertimeValidated : null
	};
}
