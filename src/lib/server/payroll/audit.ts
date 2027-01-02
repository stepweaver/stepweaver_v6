import { addCalendarDays } from '$lib/journal/mileage';
import { uspsPayPeriod } from './clock';
import type { SettledWeek } from './earnings';
import type { OfficialPayroll, OfficialWeek } from './history';

const categories = [
	'straight',
	'overtime',
	'penalty',
	'extended',
	'sunday',
	'night',
	'christmas'
] as const;
type Hours = Record<(typeof categories)[number], number>;
type AuditWeek = {
	start: string;
	end: string;
	expected: number | null;
	reported: number | null;
	flsa: number | null;
	delta: number | null;
	worked: number | null;
	leave: number | null;
	reportedWork: number | null;
	journalHours: Hours | null;
	officialHours: Hours | null;
	crossFoot: number | null;
	status: string;
};
export type AuditPeriod = {
	key: string;
	start: string;
	end: string;
	payDate: string | null;
	net: number | null;
	expected: number | null;
	reported: number | null;
	flsa: number | null;
	delta: number | null;
	status: string;
	weeks: AuditWeek[];
};

function auditWeek(start: string, journal?: SettledWeek, actual?: OfficialWeek): AuditWeek {
	// A manual reconciliation is not independent evidence of expected pay.
	const independent =
		journal?.included && journal.days.every((day) => !day.verified || day.paidUnits === 0);
	const expected = independent ? journal.grossCents : null;
	const reported = actual?.grossCents ?? null;
	const flsa = actual?.flsaCents ?? null;
	const delta =
		expected !== null && reported !== null && flsa !== null ? expected - (reported - flsa) : null;
	const officialHours: Hours | null = actual
		? {
				straight: actual.straightUnits,
				overtime: actual.overtimeUnits,
				penalty: actual.penaltyUnits,
				extended: actual.extendedUnits,
				sunday: actual.sundayUnits,
				night: actual.nightUnits,
				christmas: 0
			}
		: null;
	const hourMismatch =
		journal &&
		independent &&
		officialHours &&
		categories.some((key) => journal.categories[key] !== officialHours[key]);
	const status =
		journal?.role === 'current' || journal?.role === 'future'
			? 'Open period'
			: !journal
				? 'No journal coverage'
				: !independent
					? 'Journal incomplete or reconciled'
					: !actual
						? 'Statement missing'
						: delta !== 0 || hourMismatch
							? 'Review difference'
							: 'Recorded totals match';
	return {
		start,
		end: addCalendarDays(start, 6),
		expected,
		reported,
		flsa,
		delta,
		worked: independent ? journal.workedUnits : null,
		leave:
			independent && journal.paidUnits !== null && journal.workedUnits !== null
				? journal.paidUnits - journal.workedUnits
				: null,
		reportedWork: actual?.workingUnits ?? null,
		journalHours: independent ? journal.categories : null,
		officialHours,
		crossFoot: actual?.crossFootUnits ?? null,
		status
	};
}

function total(values: (number | null)[]): number | null {
	return values.every((value) => value !== null)
		? values.reduce<number>((sum, value) => sum + (value ?? 0), 0)
		: null;
}

export function buildPayAudit(
	weeks: readonly SettledWeek[],
	history: OfficialPayroll | null
): AuditPeriod[] {
	const journal = new Map(weeks.map((week) => [week.weekStart, week]));
	const statements = new Map(
		(history?.statements ?? []).map((statement) => [statement.periodStart, statement])
	);
	const starts = new Set(statements.keys());
	for (const week of weeks) {
		const period = uspsPayPeriod(week.weekStart);
		starts.add(period.week === 1 ? week.weekStart : addCalendarDays(week.weekStart, -7));
	}
	return [...starts]
		.sort()
		.reverse()
		.map((start) => {
			const statement = statements.get(start);
			const period = uspsPayPeriod(start);
			const rows = [start, addCalendarDays(start, 7)].map((date) =>
				auditWeek(
					date,
					journal.get(date),
					statement?.weeks.find((week) => week.weekStart === date)
				)
			);
			const delta = total(rows.map((row) => row.delta));
			const status = rows.some((row) => row.status === 'Open period')
				? 'Open period'
				: delta === null
					? 'Incomplete comparison'
					: rows.some((row) => row.status === 'Review difference')
						? 'Review difference'
						: 'Recorded totals match';
			return {
				key: `${statement?.year ?? period.year}-${String(statement?.payPeriod ?? period.payPeriod).padStart(2, '0')}`,
				start,
				end: addCalendarDays(start, 13),
				payDate: statement?.payDate ?? null,
				net: statement?.netCents ?? null,
				expected: total(rows.map((row) => row.expected)),
				reported: statement?.grossCents ?? null,
				flsa: total(rows.map((row) => row.flsa)),
				delta,
				status,
				weeks: rows
			};
		});
}

function difference(expected: number | null, reported: number | null): number | null {
	return expected === null || reported === null ? null : expected - reported;
}

function decimal(value: number | null): string {
	return value === null ? '' : (value / 100).toFixed(2);
}

// All content is generated from dates, integer quantities and static labels; no user text.
export function payAuditCsv(periods: readonly AuditPeriod[]): string {
	const header = [
		'pay_period',
		'week_start',
		'week_end',
		'pay_date',
		'status',
		'journal_gross',
		'official_gross',
		'official_flsa',
		'journal_minus_official_excluding_flsa',
		'journal_work_hours',
		'journal_leave_hours',
		'official_work_hours',
		'official_crossfoot_hours',
		...categories.flatMap((key) => [
			`journal_${key}_hours`,
			`official_${key}_hours`,
			`difference_${key}_hours`
		]),
		'period_net'
	];
	const lines = periods.flatMap((period) => [
		[
			period.key,
			period.start,
			period.end,
			period.payDate ?? '',
			`Period: ${period.status}`,
			decimal(period.expected),
			decimal(period.reported),
			decimal(period.flsa),
			decimal(period.delta),
			decimal(total(period.weeks.map((week) => week.worked))),
			decimal(total(period.weeks.map((week) => week.leave))),
			decimal(total(period.weeks.map((week) => week.reportedWork))),
			decimal(total(period.weeks.map((week) => week.crossFoot))),
			...categories.flatMap((key) => [
				decimal(total(period.weeks.map((week) => week.journalHours?.[key] ?? null))),
				decimal(total(period.weeks.map((week) => week.officialHours?.[key] ?? null))),
				decimal(
					difference(
						total(period.weeks.map((week) => week.journalHours?.[key] ?? null)),
						total(period.weeks.map((week) => week.officialHours?.[key] ?? null))
					)
				)
			]),
			decimal(period.net)
		],
		...period.weeks.map((week) => [
			period.key,
			week.start,
			week.end,
			period.payDate ?? '',
			week.status,
			decimal(week.expected),
			decimal(week.reported),
			decimal(week.flsa),
			decimal(week.delta),
			decimal(week.worked),
			decimal(week.leave),
			decimal(week.reportedWork),
			decimal(week.crossFoot),
			...categories.flatMap((key) => [
				decimal(week.journalHours?.[key] ?? null),
				decimal(week.officialHours?.[key] ?? null),
				decimal(difference(week.journalHours?.[key] ?? null, week.officialHours?.[key] ?? null))
			]),
			''
		])
	]);
	return (
		[header, ...lines]
			.map((line) => line.map((value) => `"${value.replaceAll('"', '""')}"`).join(','))
			.join('\r\n') + '\r\n'
	);
}
