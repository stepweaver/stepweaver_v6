/**
 * Employee shift report. Built from payroll-engine hour units and an allowlist.
 * Pay rates, earnings, deductions, and internal ids are not fields on this model.
 */
import {
	ACTIVITY_CATEGORY_LABEL,
	DISCREPANCY_STATUS_LABEL,
	discrepancyDifference,
	type ActivityEntry,
	type ReportProfile,
	type TimekeepingDiscrepancy
} from './documentation';
import { formatHourUnits } from './weekly-progress';

export const REPORT_DISCLAIMER =
	'Employee-maintained record. Not an official USPS timekeeping statement. Hours classifications are estimates subject to applicable contractual provisions.';

export const REPORT_KIND = 'employee-shift-report';

/** Twelve-hour display scale, matching the timecard day bar. Not an overtime rule. */
const BAR_SCALE_UNITS = 1200;

const CLASSIFICATION_NOTE =
	'Regular, overtime, and penalty overtime hours are the payroll engine’s classifications for each service day. This report does not calculate them again.';

const DECEMBER_NOTE =
	'December: the payroll engine does not classify penalty overtime. Hours that would otherwise be penalty stay at overtime until the extended rule past 12.00 hours in a day or 60.00 hours in a week. This report repeats that result.';

const PREMIUM_NOTE =
	'Sunday premium, night differential, and Christmas-worked pay sit on time already counted. They are omitted so working hours are not listed twice.';

const MULTI_SHIFT_NOTE =
	'A day with more than one tour uses the engine’s combined daily classification. Tours stay separate, and overtime is not split again per tour.';

const LUNCH_RING_NOTE =
	'In-from-lunch is shown only when that ring was stored. A meal length without that ring is not turned into a clock time.';

const OFFICIAL_NOTE =
	'Official hours appear only when you enter them on a discrepancy. Imported pay statements are not copied into this report.';

const PARTIAL_NOTE =
	'Incomplete tours are left out of classified totals. A missing ring is not treated as zero and is not filled in.';

const EXTENDED_NOTE =
	'Hours past 12 in a day or 60 in a week stay in the engine’s “Past 12 or 60” class. They are not folded into penalty overtime.';

const LEAVE_NOTE =
	'A day with no clock rings and classified straight time came from a paid-leave record. Those hours are labeled as leave, not as a tour.';

export type HoursClassification = {
	regularUnits: number;
	overtimeUnits: number;
	penaltyUnits: number;
	extendedUnits: number;
};

export type ReportCatalogShift = {
	source: 'personally-recorded';
	beginTour: string | null;
	outToLunch: string | null;
	inFromLunch: string | null;
	endTour: string | null;
	additionalRings: { label: string; ring: string }[];
	elapsedUnits: number | null;
	unpaidBreakUnits: number | null;
	netUnits: number | null;
	incomplete: boolean;
	reasons: string[];
	note: string | null;
	/** Only assignment facts, never grievance amounts. */
	crossCraft?: { ruralUnits: number | null; note: string | null } | null;
};

export type CatalogHoursSource = 'clock-rings' | 'paid-leave' | 'non-working' | 'unavailable';

export type ReportCatalogDay = {
	date: string;
	weekStart: string;
	weekEnd: string;
	payPeriodYear: number;
	payPeriod: number;
	payPeriodWeek: 1 | 2;
	routeLabel: string | null;
	hoursSource: CatalogHoursSource;
	shifts: ReportCatalogShift[];
	classification: HoursClassification | null;
	netUnits: number | null;
	weeklyCumulativeUnits: number | null;
	dailyCumulativeUnits: number | null;
};

export type ReportCatalogWeek = {
	weekStart: string;
	weekEnd: string;
	payPeriodYear: number;
	payPeriod: number;
	payPeriodWeek: 1 | 2;
	classification: HoursClassification | null;
	netUnits: number | null;
	partial: boolean;
	decemberPenaltyExcluded: boolean;
};

export type ReportCatalog = {
	days: ReportCatalogDay[];
	weeks: ReportCatalogWeek[];
	limitations: string[];
};

export type ReportOptions = {
	includeIdentity: boolean;
	includeStation: boolean;
	includeRoutes: boolean;
	includeClockRings: boolean;
	includeHours: boolean;
	includeWeeklyCumulative: boolean;
	includeGeneralNotes: boolean;
	includeActivity: boolean;
	includeDiscrepancies: boolean;
	includeSupervisorNames: boolean;
};

export const DEFAULT_REPORT_OPTIONS: ReportOptions = {
	includeIdentity: true,
	includeStation: true,
	includeRoutes: true,
	includeClockRings: true,
	includeHours: true,
	includeWeeklyCumulative: true,
	includeGeneralNotes: true,
	includeActivity: true,
	includeDiscrepancies: true,
	includeSupervisorNames: true
};

export type ReportScope =
	| { kind: 'shift'; date: string }
	| { kind: 'week'; start: string; end: string }
	| { kind: 'period'; start: string; end: string; label: string }
	| { kind: 'custom'; start: string; end: string };

export type HoursPair = {
	decimal: string;
	hoursMinutes: string;
};

export type HoursBarSegment = {
	kind: 'regular' | 'overtime' | 'penalty' | 'extended';
	label: string;
	decimal: string;
	hoursMinutes: string;
	widthPercent: number;
};

export type ReportShift = {
	source: 'personally-recorded';
	beginTour: string | null;
	outToLunch: string | null;
	inFromLunch: string | null;
	endTour: string | null;
	additionalRings: { label: string; ring: string }[];
	elapsed: HoursPair | null;
	unpaidBreak: HoursPair | null;
	net: HoursPair | null;
	dailyCumulative: HoursPair | null;
	incomplete: boolean;
	reasons: string[];
	note: string | null;
};

export type ReportActivity = {
	category: string | null;
	body: string;
	eventAt: string | null;
	createdAt: string;
	supervisorName: string | null;
};

export type ReportDiscrepancy = {
	personal: HoursPair | null;
	official: HoursPair | null;
	difference: HoursPair | null;
	observedOn: string;
	description: string;
	requestedCorrection: string;
	status: string;
	supervisorName: string | null;
	differenceNote: string;
};

export type ReportDay = {
	date: string;
	route: string | null;
	hoursSource: CatalogHoursSource;
	shifts: ReportShift[];
	classification: HoursClassification | null;
	classificationPairs: {
		regular: HoursPair;
		overtime: HoursPair;
		penalty: HoursPair;
		extended: HoursPair | null;
	} | null;
	bar: { segments: HoursBarSegment[]; text: string } | null;
	weeklyCumulative: HoursPair | null;
	dailyCumulative: HoursPair | null;
	notes: string[];
	activity: ReportActivity[];
	discrepancies: ReportDiscrepancy[];
};

export type ShiftReport = {
	kind: typeof REPORT_KIND;
	generatedAt: string;
	disclaimer: typeof REPORT_DISCLAIMER;
	scope: ReportScope['kind'];
	period: { label: string; start: string; end: string };
	employee: { displayName: string | null; position: string | null; station: string | null };
	summary: {
		net: HoursPair | null;
		regular: HoursPair | null;
		overtime: HoursPair | null;
		penalty: HoursPair | null;
		extended: HoursPair | null;
		unpaidBreak: HoursPair | null;
		incompleteDays: number;
		bar: { segments: HoursBarSegment[]; text: string } | null;
	};
	days: ReportDay[];
	limitations: string[];
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const REASON_TEXT: Record<string, string> = {
	'missing-date': 'The date was not usable',
	'missing-start': 'Begin Tour was not recorded',
	'missing-end': 'End Tour was not recorded',
	'invalid-clock': 'A clock ring could not be read',
	'missing-lunch': 'Unpaid meal length was not recorded',
	'invalid-lunch': 'Unpaid meal length could not be read',
	'lunch-contradiction': 'Lunch start and length disagree',
	'lunch-longer-than-shift': 'Unpaid meal is longer than the tour',
	'lunch-outside-shift': 'Unpaid meal falls outside the tour',
	'lunch-timing-unknown': 'Meal timing is unknown',
	'overlapping-shifts': 'Two tours overlap',
	'contradictory-attendance': 'The day is marked both worked and off',
	'invalid-leave': 'Paid leave hours could not be read',
	undocumented: 'No tour is on file'
};

const HIDDEN_REASONS = new Set(['rate-unconfigured', 'no-pay-rule']);

export function formatHoursPair(units: number | null): HoursPair | null {
	if (units === null || !Number.isInteger(units)) return null;
	const decimal = formatHourUnits(units);
	const negative = units < 0;
	const absolute = Math.abs(units);
	let hours = Math.floor(absolute / 100);
	let minutes = Math.round(((absolute % 100) * 60) / 100);
	if (minutes === 60) {
		hours += 1;
		minutes = 0;
	}
	const hoursMinutes = `${hours}h ${String(minutes).padStart(2, '0')}m`;
	return {
		decimal,
		hoursMinutes: `${negative ? '-' : ''}${hoursMinutes}`
	};
}

export function hoursBar(
	classification: HoursClassification | null
): { segments: HoursBarSegment[]; text: string } | null {
	if (!classification) return null;
	const rows: { kind: HoursBarSegment['kind']; label: string; units: number }[] = [
		{ kind: 'regular', label: 'Regular', units: classification.regularUnits },
		{ kind: 'overtime', label: 'Overtime', units: classification.overtimeUnits },
		{ kind: 'penalty', label: 'Penalty overtime', units: classification.penaltyUnits },
		{ kind: 'extended', label: 'Past 12 or 60', units: classification.extendedUnits }
	];
	const visible = rows.filter((row) => row.units > 0);
	const segments = visible.map((row) => {
		const pair = formatHoursPair(row.units);
		return {
			kind: row.kind,
			label: row.label,
			decimal: pair?.decimal ?? '0.00',
			hoursMinutes: pair?.hoursMinutes ?? '0h 00m',
			widthPercent: Math.min(100, (row.units / BAR_SCALE_UNITS) * 100)
		};
	});
	const text =
		visible.length === 0
			? 'No classified working hours.'
			: visible
					.map((row) => {
						const pair = formatHoursPair(row.units);
						return `${row.label} ${pair?.decimal ?? '0.00'} (${pair?.hoursMinutes ?? '0h 00m'})`;
					})
					.join('; ');
	return { segments, text };
}

export function defaultReportOptions(): ReportOptions {
	return { ...DEFAULT_REPORT_OPTIONS };
}

export function attachRouteLabels(
	catalog: ReportCatalog,
	labels: readonly { date: string; label: string | null }[]
): ReportCatalog {
	const byDate = new Map(labels.map((row) => [row.date, row.label]));
	return {
		...catalog,
		days: catalog.days.map((day) => ({
			...day,
			routeLabel: byDate.get(day.date) ?? null
		}))
	};
}

export function reportPreviewLayout(viewportWidth: number): 'stacked' | 'document' {
	return viewportWidth < 720 ? 'stacked' : 'document';
}

export function shareMethod(capabilities: {
	webShare: boolean;
	clipboard: boolean;
}): 'web-share' | 'clipboard' | 'download' {
	if (capabilities.webShare) return 'web-share';
	if (capabilities.clipboard) return 'clipboard';
	return 'download';
}

export function reportDownloadName(report: ShiftReport): string {
	return `employee-shift-report-${report.period.start}.txt`;
}

function isDay(value: string): boolean {
	return ISO_DATE.test(value);
}

function scopeRange(scope: ReportScope): { start: string; end: string; label: string } | null {
	if (scope.kind === 'shift') {
		if (!isDay(scope.date)) return null;
		return { start: scope.date, end: scope.date, label: `Shift ${scope.date}` };
	}
	if (!isDay(scope.start) || !isDay(scope.end) || scope.start > scope.end) return null;
	const span = Math.round(
		(Date.parse(`${scope.end}T00:00:00Z`) - Date.parse(`${scope.start}T00:00:00Z`)) / 86_400_000
	);
	if (span > 120) return null;
	if (scope.kind === 'week')
		return {
			start: scope.start,
			end: scope.end,
			label: `Service week ${scope.start} – ${scope.end}`
		};
	if (scope.kind === 'period') {
		return { start: scope.start, end: scope.end, label: scope.label };
	}
	return {
		start: scope.start,
		end: scope.end,
		label: `Custom range ${scope.start} – ${scope.end}`
	};
}

function reasonLines(reasons: readonly string[]): string[] {
	const lines: string[] = [];
	for (const reason of reasons) {
		if (HIDDEN_REASONS.has(reason)) continue;
		lines.push(REASON_TEXT[reason] ?? 'This tour could not be classified');
	}
	return [...new Set(lines)];
}

function addClass(
	total: HoursClassification,
	next: HoursClassification | null
): HoursClassification {
	if (!next) return total;
	return {
		regularUnits: total.regularUnits + next.regularUnits,
		overtimeUnits: total.overtimeUnits + next.overtimeUnits,
		penaltyUnits: total.penaltyUnits + next.penaltyUnits,
		extendedUnits: total.extendedUnits + next.extendedUnits
	};
}

function emptyClass(): HoursClassification {
	return { regularUnits: 0, overtimeUnits: 0, penaltyUnits: 0, extendedUnits: 0 };
}

function activitySortKey(entry: ActivityEntry): string {
	return `${entry.eventAt ?? entry.createdAt}\u0000${entry.createdAt}`;
}

function supervisor(value: string | null, include: boolean): string | null {
	if (!include) return null;
	const trimmed = value?.trim() ?? '';
	return trimmed ? trimmed : null;
}

export function buildShiftReport(input: {
	catalog: ReportCatalog;
	profile: ReportProfile;
	activity: readonly ActivityEntry[];
	discrepancies: readonly TimekeepingDiscrepancy[];
	options: ReportOptions;
	scope: ReportScope;
	generatedAt: string;
	/** Per-entry include flags for this snapshot. Defaults to the stored flag. */
	activityIncluded?: ReadonlyMap<string, boolean>;
	discrepancyIncluded?: ReadonlyMap<string, boolean>;
}): ShiftReport | null {
	const range = scopeRange(input.scope);
	if (!range) return null;
	const options = input.options;
	const days = input.catalog.days
		.filter((day) => day.date >= range.start && day.date <= range.end)
		.sort((left, right) => left.date.localeCompare(right.date));

	const fullWeeks = input.catalog.weeks.filter(
		(week) => week.weekStart >= range.start && week.weekEnd <= range.end
	);
	const rangeIsExactWeeks =
		fullWeeks.length > 0 &&
		fullWeeks[0]?.weekStart === range.start &&
		fullWeeks[fullWeeks.length - 1]?.weekEnd === range.end &&
		fullWeeks.every((week, index) => {
			if (index === 0) return true;
			const previous = fullWeeks[index - 1];
			if (!previous) return false;
			const gap = Math.round(
				(Date.parse(`${week.weekStart}T00:00:00Z`) - Date.parse(`${previous.weekEnd}T00:00:00Z`)) /
					86_400_000
			);
			return gap === 1;
		});

	let classification = emptyClass();
	let classified = false;
	if (rangeIsExactWeeks && fullWeeks.every((week) => week.classification)) {
		for (const week of fullWeeks) {
			classification = addClass(classification, week.classification);
			classified = true;
		}
	} else {
		for (const day of days) {
			if (!day.classification) continue;
			classification = addClass(classification, day.classification);
			classified = true;
		}
	}

	let netUnits = 0;
	let netKnown = false;
	let unpaidUnits = 0;
	let unpaidKnown = false;
	let incompleteDays = 0;
	for (const day of days) {
		if (day.hoursSource === 'non-working') continue;
		if (day.netUnits !== null) {
			netUnits += day.netUnits;
			netKnown = true;
		}
		if (day.shifts.some((shift) => shift.incomplete) || day.hoursSource === 'unavailable') {
			incompleteDays += 1;
		}
		for (const shift of day.shifts) {
			if (shift.unpaidBreakUnits === null) continue;
			unpaidUnits += shift.unpaidBreakUnits;
			unpaidKnown = true;
		}
	}

	const reportDays: ReportDay[] = days.map((day) => {
		let running = 0;
		let runningKnown = true;
		const shifts: ReportShift[] = options.includeClockRings
			? day.shifts.map((shift) => {
					if (shift.netUnits === null) runningKnown = false;
					else if (runningKnown) running += shift.netUnits;
					return {
						source: 'personally-recorded' as const,
						beginTour: shift.beginTour,
						outToLunch: shift.outToLunch,
						inFromLunch: shift.inFromLunch,
						endTour: shift.endTour,
						additionalRings: shift.additionalRings.map((ring) => ({ ...ring })),
						elapsed: formatHoursPair(shift.elapsedUnits),
						unpaidBreak: formatHoursPair(shift.unpaidBreakUnits),
						net: formatHoursPair(shift.netUnits),
						dailyCumulative:
							options.includeWeeklyCumulative && runningKnown && shift.netUnits !== null
								? formatHoursPair(running)
								: null,
						incomplete: shift.incomplete,
						reasons: reasonLines(shift.reasons),
						note: options.includeGeneralNotes ? shift.note : null
					};
				})
			: [];
		const pairs = day.classification
			? {
					regular: formatHoursPair(day.classification.regularUnits)!,
					overtime: formatHoursPair(day.classification.overtimeUnits)!,
					penalty: formatHoursPair(day.classification.penaltyUnits)!,
					extended:
						day.classification.extendedUnits > 0
							? formatHoursPair(day.classification.extendedUnits)
							: null
				}
			: null;
		const activity = options.includeActivity
			? input.activity
					.filter((entry) => entry.shiftDate === day.date)
					.filter((entry) => input.activityIncluded?.get(entry.id) ?? entry.includeInReport)
					.slice()
					.sort((left, right) => activitySortKey(left).localeCompare(activitySortKey(right)))
					.map((entry) => ({
						category: entry.category ? ACTIVITY_CATEGORY_LABEL[entry.category] : null,
						body: entry.body,
						eventAt: entry.eventAt,
						createdAt: entry.createdAt,
						supervisorName: supervisor(entry.supervisorName, options.includeSupervisorNames)
					}))
			: [];
		const discrepancies = options.includeDiscrepancies
			? input.discrepancies
					.filter((entry) => entry.shiftDate === day.date)
					.filter((entry) => input.discrepancyIncluded?.get(entry.id) ?? entry.includeInReport)
					.map((entry) => {
						const difference = discrepancyDifference(entry.personalUnits, entry.officialUnits);
						let differenceNote =
							'Difference is personally recorded hours minus officially reported hours.';
						if (entry.personalUnits === null || entry.officialUnits === null) {
							differenceNote =
								'No difference was calculated because personally recorded hours, officially reported hours, or both were not entered.';
						}
						return {
							personal: formatHoursPair(entry.personalUnits),
							official: formatHoursPair(entry.officialUnits),
							difference: formatHoursPair(difference),
							observedOn: entry.observedOn,
							description: entry.description,
							requestedCorrection: entry.requestedCorrection,
							status: DISCREPANCY_STATUS_LABEL[entry.status],
							supervisorName: supervisor(entry.supervisorName, options.includeSupervisorNames),
							differenceNote
						};
					})
			: [];
		return {
			date: day.date,
			route: options.includeRoutes ? day.routeLabel : null,
			hoursSource: day.hoursSource,
			shifts,
			classification: options.includeHours ? day.classification : null,
			classificationPairs: options.includeHours ? pairs : null,
			bar: options.includeHours ? hoursBar(day.classification) : null,
			weeklyCumulative: options.includeWeeklyCumulative
				? formatHoursPair(day.weeklyCumulativeUnits)
				: null,
			dailyCumulative: options.includeWeeklyCumulative
				? formatHoursPair(day.dailyCumulativeUnits)
				: null,
			notes: options.includeGeneralNotes
				? day.shifts.map((shift) => shift.note).filter((note): note is string => Boolean(note))
				: [],
			activity,
			discrepancies
		};
	});

	const limitations = new Set<string>([CLASSIFICATION_NOTE, PREMIUM_NOTE, OFFICIAL_NOTE]);
	if (days.some((day) => day.shifts.length > 1)) limitations.add(MULTI_SHIFT_NOTE);
	if (
		days.some((day) =>
			day.shifts.some(
				(shift) =>
					shift.unpaidBreakUnits !== null &&
					shift.inFromLunch === null &&
					(shift.unpaidBreakUnits ?? 0) > 0
			)
		)
	) {
		limitations.add(LUNCH_RING_NOTE);
	}
	if (incompleteDays > 0 || days.some((day) => day.hoursSource === 'unavailable')) {
		limitations.add(PARTIAL_NOTE);
	}
	if (classified && classification.extendedUnits > 0) limitations.add(EXTENDED_NOTE);
	if (days.some((day) => day.hoursSource === 'paid-leave')) limitations.add(LEAVE_NOTE);
	if (
		fullWeeks.some((week) => week.decemberPenaltyExcluded) ||
		days.some((day) => day.date.slice(5, 7) === '12')
	) {
		limitations.add(DECEMBER_NOTE);
	}
	for (const note of input.catalog.limitations) limitations.add(note);

	const summaryClass = classified ? classification : null;
	const report: ShiftReport = {
		kind: REPORT_KIND,
		generatedAt: input.generatedAt,
		disclaimer: REPORT_DISCLAIMER,
		scope: input.scope.kind,
		period: range,
		employee: {
			displayName: options.includeIdentity ? input.profile.displayName.trim() || null : null,
			position: options.includeIdentity ? input.profile.position.trim() || null : null,
			station: options.includeStation ? input.profile.station.trim() || null : null
		},
		summary: {
			net: options.includeHours && netKnown ? formatHoursPair(netUnits) : null,
			regular:
				options.includeHours && summaryClass ? formatHoursPair(summaryClass.regularUnits) : null,
			overtime:
				options.includeHours && summaryClass ? formatHoursPair(summaryClass.overtimeUnits) : null,
			penalty:
				options.includeHours && summaryClass ? formatHoursPair(summaryClass.penaltyUnits) : null,
			extended:
				options.includeHours && summaryClass && summaryClass.extendedUnits > 0
					? formatHoursPair(summaryClass.extendedUnits)
					: null,
			unpaidBreak: options.includeHours && unpaidKnown ? formatHoursPair(unpaidUnits) : null,
			incompleteDays,
			bar: options.includeHours ? hoursBar(summaryClass) : null
		},
		days: reportDays,
		limitations: [...limitations]
	};
	return structuredClone(report);
}

const ALLOWED_KEYS = new Set([
	'kind',
	'generatedAt',
	'disclaimer',
	'scope',
	'period',
	'employee',
	'summary',
	'days',
	'limitations',
	'label',
	'start',
	'end',
	'displayName',
	'position',
	'station',
	'net',
	'regular',
	'overtime',
	'penalty',
	'extended',
	'unpaidBreak',
	'incompleteDays',
	'bar',
	'segments',
	'text',
	'date',
	'route',
	'hoursSource',
	'shifts',
	'classification',
	'classificationPairs',
	'weeklyCumulative',
	'dailyCumulative',
	'notes',
	'activity',
	'discrepancies',
	'source',
	'beginTour',
	'outToLunch',
	'inFromLunch',
	'endTour',
	'additionalRings',
	'ring',
	'elapsed',
	'incomplete',
	'reasons',
	'note',
	'decimal',
	'hoursMinutes',
	'widthPercent',
	'category',
	'body',
	'eventAt',
	'createdAt',
	'supervisorName',
	'personal',
	'official',
	'difference',
	'observedOn',
	'description',
	'requestedCorrection',
	'status',
	'differenceNote',
	'regularUnits',
	'overtimeUnits',
	'penaltyUnits',
	'extendedUnits'
]);

function keysAllowed(value: unknown): boolean {
	if (Array.isArray(value)) return value.every((item) => keysAllowed(item));
	if (!value || typeof value !== 'object') return true;
	for (const [key, child] of Object.entries(value)) {
		if (!ALLOWED_KEYS.has(key)) return false;
		if (!keysAllowed(child)) return false;
	}
	return true;
}

function allowNode(value: unknown): unknown {
	if (Array.isArray(value)) return value.map((item) => allowNode(item));
	if (!value || typeof value !== 'object') return value;
	const copy: Record<string, unknown> = {};
	for (const [key, child] of Object.entries(value)) {
		if (!ALLOWED_KEYS.has(key)) continue;
		copy[key] = allowNode(child);
	}
	return copy;
}

export function serializeShiftReport(report: ShiftReport): string {
	const payload = allowNode(report);
	const json = JSON.stringify(payload);
	if (!keysAllowed(JSON.parse(json))) {
		throw new Error('Report payload failed the export allowlist.');
	}
	return json;
}

function pairText(pair: HoursPair | null, missing = 'Not recorded'): string {
	if (!pair) return missing;
	return `${pair.decimal} (${pair.hoursMinutes})`;
}

export function formatReportText(report: ShiftReport): string {
	const safe = JSON.parse(serializeShiftReport(report)) as ShiftReport;
	const lines: string[] = ['Employee Shift Report', ''];
	lines.push(`Reporting period: ${safe.period.label}`);
	lines.push(`From ${safe.period.start} through ${safe.period.end}`);
	lines.push(`Generated: ${safe.generatedAt}`);
	lines.push('');
	lines.push('Employee');
	lines.push(`Name: ${safe.employee.displayName ?? 'Not recorded'}`);
	lines.push(`Position: ${safe.employee.position ?? 'Not recorded'}`);
	lines.push(`Station or installation: ${safe.employee.station ?? 'Not recorded'}`);
	lines.push('');
	lines.push('Hours summary');
	lines.push(
		`Net paid hours (personally recorded, including recorded leave): ${pairText(safe.summary.net, 'Incomplete')}`
	);
	lines.push(`Unpaid break: ${pairText(safe.summary.unpaidBreak, 'Not recorded')}`);
	lines.push(`Regular: ${pairText(safe.summary.regular, 'Not classified')}`);
	lines.push(`Overtime: ${pairText(safe.summary.overtime, 'Not classified')}`);
	lines.push(`Penalty overtime: ${pairText(safe.summary.penalty, 'Not classified')}`);
	if (safe.summary.extended) lines.push(`Past 12 or 60: ${pairText(safe.summary.extended)}`);
	if (safe.summary.bar) lines.push(`Hours: ${safe.summary.bar.text}`);
	if (safe.summary.incompleteDays > 0) {
		lines.push(`Incomplete days: ${safe.summary.incompleteDays}`);
	}
	lines.push('');
	if (safe.days.length > 1) {
		lines.push('Period summary above. Individual shifts follow.');
		lines.push('');
	}
	for (const day of safe.days) {
		lines.push(`Shift ${day.date}`);
		lines.push(`Source: ${sourceLabel(day.hoursSource)}`);
		if (day.route) lines.push(`Route or assignment: ${day.route}`);
		if (day.weeklyCumulative) {
			lines.push(`Weekly cumulative: ${pairText(day.weeklyCumulative)}`);
		}
		if (day.dailyCumulative) lines.push(`Daily cumulative: ${pairText(day.dailyCumulative)}`);
		if (day.shifts.length === 0) lines.push('Clock rings: none recorded');
		for (const [index, shift] of day.shifts.entries()) {
			const title = day.shifts.length > 1 ? `Tour ${index + 1}` : 'Clock rings';
			lines.push(title);
			lines.push(`Begin tour: ${shift.beginTour ?? 'Not recorded'}`);
			lines.push(`Out to lunch: ${shift.outToLunch ?? 'Not recorded'}`);
			lines.push(`In from lunch: ${shift.inFromLunch ?? 'Not recorded'}`);
			lines.push(`End tour: ${shift.endTour ?? 'Not recorded'}`);
			for (const ring of shift.additionalRings) lines.push(`${ring.label}: ${ring.ring}`);
			lines.push(`Elapsed: ${pairText(shift.elapsed)}`);
			lines.push(`Unpaid break: ${pairText(shift.unpaidBreak)}`);
			lines.push(`Net working hours: ${pairText(shift.net, 'Incomplete')}`);
			if (shift.dailyCumulative) lines.push(`Daily cumulative: ${pairText(shift.dailyCumulative)}`);
			for (const reason of shift.reasons) lines.push(`Incomplete: ${reason}`);
			if (shift.note) lines.push(`Note: ${shift.note}`);
		}
		if (day.classificationPairs) {
			lines.push(`Regular: ${pairText(day.classificationPairs.regular)}`);
			lines.push(`Overtime: ${pairText(day.classificationPairs.overtime)}`);
			lines.push(`Penalty overtime: ${pairText(day.classificationPairs.penalty)}`);
			if (day.classificationPairs.extended) {
				lines.push(`Past 12 or 60: ${pairText(day.classificationPairs.extended)}`);
			}
		} else if (day.hoursSource !== 'non-working') {
			lines.push('Hours classification: not available for this day');
		}
		if (day.bar) lines.push(`Hours: ${day.bar.text}`);
		if (day.notes.length > 0 && day.shifts.every((shift) => !shift.note)) {
			for (const note of day.notes) lines.push(`Note: ${note}`);
		}
		if (day.activity.length > 0) {
			lines.push('Activity log');
			for (const entry of day.activity) {
				const when = entry.eventAt ? `event ${entry.eventAt}` : 'event time not recorded';
				const category = entry.category ?? 'Note';
				lines.push(`- ${category}; ${when}; written ${entry.createdAt}`);
				if (entry.supervisorName) lines.push(`  Supervisor: ${entry.supervisorName}`);
				lines.push(`  ${entry.body}`);
			}
		}
		for (const item of day.discrepancies) {
			lines.push('Timekeeping discrepancy');
			lines.push(`Status: ${item.status}`);
			lines.push(`Observed: ${item.observedOn}`);
			lines.push(`Personally recorded: ${pairText(item.personal)}`);
			lines.push(`Officially reported: ${pairText(item.official)}`);
			lines.push(`Difference: ${pairText(item.difference, 'Not calculated')}`);
			lines.push(item.differenceNote);
			if (item.description) lines.push(`Description: ${item.description}`);
			if (item.requestedCorrection) lines.push(`Requested correction: ${item.requestedCorrection}`);
			if (item.supervisorName) lines.push(`Supervisor: ${item.supervisorName}`);
		}
		lines.push('');
	}
	if (safe.limitations.length > 0) {
		lines.push('Notes on these hours');
		for (const note of safe.limitations) lines.push(`- ${note}`);
		lines.push('');
	}
	lines.push(safe.disclaimer);
	return lines.join('\n');
}

function sourceLabel(source: CatalogHoursSource): string {
	switch (source) {
		case 'clock-rings':
			return 'Personally recorded clock rings';
		case 'paid-leave':
			return 'Paid leave on file, not a clock-ring tour';
		case 'non-working':
			return 'Non-working day';
		case 'unavailable':
			return 'Record incomplete; hours were not classified';
	}
}

export function reportDocumentOutline(report: ShiftReport): string[] {
	const outline = ['Employee Shift Report', 'Reporting period', 'Hours summary'];
	if (report.days.length > 1) outline.push('Period summary');
	outline.push('Shift details');
	if (report.days.some((day) => day.activity.length > 0)) outline.push('Activity log');
	if (report.days.some((day) => day.discrepancies.length > 0)) outline.push('Discrepancy details');
	outline.push('Disclaimer');
	return outline;
}

export const REPORT_PRINT = {
	theme: 'light',
	background: '#ffffff',
	color: '#1c1917',
	tableLayout: 'fixed',
	dayBreak: 'avoid',
	overflow: 'visible'
} as const;
