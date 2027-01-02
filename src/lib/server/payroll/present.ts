import { payAuditCsv, type AuditPeriod } from './audit';
import type { CategoryUnits, DayPayKind, SettledDay, TimelineRecord } from './earnings';
import type { EarningsProjection } from './project';
import { addCalendarDays } from '$lib/journal/mileage';
import {
	formatPostalHours,
	GRIEVANCE_STATUS_LABEL,
	mergeCrossCraftSummaries,
	moneyInputFromCents,
	multiplierInput,
	type CrossCraftSummary,
	type GrievanceStatus
} from '$lib/payroll/cross-craft';
import {
	formatClock,
	mealUnitsFromLunchMinutes,
	parseClock,
	serviceWeekEnd,
	serviceWeekStart,
	uspsPayPeriod
} from './clock';
import { CARRIER_PAY_RULES, penaltyExcluded, roundDiv, ruleFor } from './parameters';
import { measureShift } from './shift';

export type TimelineSegment = {
	kind: 'straight' | 'overtime' | 'penalty' | 'extended';
	label: string;
	hours: string;
	/** Percent of the 12.00-hour daily scale. */
	widthPercent: number;
};

export type DayPayBreakdown = {
	kind: DayPayKind;
	label: string;
	hours: string;
	gross: string;
	rateNote: string;
};

export type DashboardDay = {
	date: string;
	label: string;
	start: string | null;
	end: string | null;
	lunchMinutes: number | null;
	/** Meal length as hundredths of an hour, e.g. 0.01. */
	mealHours: string | null;
	workedHours: string | null;
	paidLeaveHours: string | null;
	cumulativeHours: string | null;
	gross: string | null;
	reasons: string[];
	verified: boolean;
	complete: boolean;
	warning: string | null;
	warningDetail: string | null;
	amazon: boolean;
	categories: { label: string; hours: string }[];
	payLines: DayPayBreakdown[];
	timeline: TimelineSegment[];
	premiums: { label: string; hours: string; gross: string | null }[];
	/**
	 * Per-shift Private Note rows for this date (Notion-backed when pageId is set).
	 * Multiple shifts keep separate notes. Not used in pay math.
	 */
	privateNotes: { pageId: string | null; text: string; start: string | null }[];
	/** True when any shift on this day has a non-empty Private Note. */
	hasPrivateNote: boolean;
	/**
	 * Field Journal fields for the first Notion-backed shift on this day.
	 * Used only on the signed-in page. Individual weigh-ins stay private.
	 */
	fieldJournal: {
		pageId: string;
		miles: number | null;
		weightLbs: number | null;
		publishPublic: boolean;
	} | null;
	/** Steward lines for this day. Separate from contractual gross. */
	crossCraft: PresentedCrossCraft | null;
	/** Existing Carrier's Log rows that can record a rural assignment. */
	crossCraftForms: CrossCraftFormView[];
};

export type PresentedCrossCraftLine = {
	date: string;
	paidHours: string;
	ruralHours: string;
	cityHours: string;
	baseRate: string;
	estimated: string;
	status: string;
	awarded: string | null;
	paid: string | null;
	paymentDate: string | null;
	paymentPayPeriod: string | null;
	notes: string | null;
	invalidReason: string | null;
};

export type PresentedCrossCraft = {
	occurrences: number;
	ruralHours: string;
	estimated: string;
	potential: string;
	pending: string;
	awarded: string;
	paid: string;
	lines: PresentedCrossCraftLine[];
};

export type CrossCraftFormView = {
	pageId: string;
	start: string | null;
	paidUnits: number | null;
	enabled: boolean;
	scope: 'full' | 'partial';
	ruralHours: string;
	notes: string;
	multiplier: string;
	status: GrievanceStatus;
	awarded: string;
	paid: string;
	paymentDate: string;
	paymentPayPeriod: string;
};

export type ChartPoint = {
	id: string;
	label: string;
	cents: number;
	amount: string;
};

export type PayrollView = {
	audit: AuditPeriod[];
	auditCsv: string;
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
		weekPaidHours: string | null;
		weekLeaveHours: string | null;
		weekGross: string | null;
		/** True when weekHours/weekGross omit incomplete days. */
		partialTotals: boolean;
		partialNote: string | null;
		payPeriodGross: string | null;
		payPeriodCrossCraft:
			| (PresentedCrossCraft & {
					contractualGross: string | null;
					potentialGross: string | null;
			  })
			| null;
		thresholds: {
			progressUnits: number;
			next: { label: string; remaining: string } | null;
			decemberPenaltyExcluded: boolean;
		};
		days: DashboardDay[];
		totals: { label: string; hours: string }[];
	};
};

const REASONS: Record<string, string> = {
	'missing-date': 'a row has no usable date',
	'missing-start': 'Begin Tour is blank',
	'missing-end': 'End Tour is blank',
	'invalid-clock': 'a clock ring is not USPS decimal (10.02) or HH:mm',
	'missing-lunch': 'lunch minutes are blank',
	'invalid-lunch': 'meal duration is not a valid hundredth-hour length',
	'lunch-contradiction': 'a lunch start has no lunch length',
	'lunch-longer-than-shift': 'lunch is longer than the shift',
	'lunch-outside-shift': 'lunch falls outside the shift',
	'lunch-timing-unknown': 'meal timing is unknown and could change a premium',
	'overlapping-shifts': 'two shifts overlap',
	'contradictory-attendance': 'a day is marked both worked and off',
	'invalid-leave': 'paid leave hours are not usable',
	'no-pay-rule': 'no pay rule covers a date',
	'rate-unconfigured': 'no hourly rate covers a date',
	undocumented: 'no tour is on file for this day'
};

const WARNING_SHORT: Record<string, string> = {
	'missing-start': 'Missing BT',
	'missing-end': 'Missing ET',
	'invalid-clock': 'Invalid ring',
	'missing-lunch': 'Missing meal',
	'invalid-lunch': 'Invalid meal',
	'lunch-timing-unknown': 'Meal timing',
	'lunch-outside-shift': 'Meal outside tour',
	'lunch-longer-than-shift': 'Meal too long',
	'lunch-contradiction': 'Meal conflict',
	'rate-unconfigured': 'Missing rate',
	'no-pay-rule': 'No pay rule',
	'overlapping-shifts': 'Overlap',
	'contradictory-attendance': 'Conflict',
	'invalid-leave': 'Invalid leave',
	undocumented: 'No tour'
};

const DAY_SCALE_UNITS = 1200;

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

function timelineSegments(units: CategoryUnits): TimelineSegment[] {
	const rows: { kind: TimelineSegment['kind']; label: string; value: number }[] = [
		{ kind: 'straight', label: 'Straight', value: units.straight },
		{ kind: 'overtime', label: 'Overtime', value: units.overtime },
		{ kind: 'penalty', label: 'Penalty', value: units.penalty },
		{ kind: 'extended', label: 'Extended', value: units.extended }
	];
	return rows
		.filter((row) => row.value > 0)
		.map((row) => ({
			kind: row.kind,
			label: row.label,
			hours: formatUnits(row.value),
			widthPercent: Math.max(0.5, (row.value / DAY_SCALE_UNITS) * 100)
		}));
}

function dayWarning(reasons: readonly string[]): { warning: string | null; detail: string | null } {
	const actionable = reasons.filter((reason) => reason !== 'undocumented');
	if (actionable.length === 0) return { warning: null, detail: null };
	const primary = actionable[0];
	return {
		warning: WARNING_SHORT[primary] ?? primary,
		detail: reasonText(actionable)
	};
}

function presentMealHours(lunchMinutes: number | null): string | null {
	if (lunchMinutes === null) return null;
	const units = mealUnitsFromLunchMinutes(lunchMinutes);
	if (units === null) return null;
	return formatUnits(units);
}

function weekIndex(weekStart: string): number {
	const year = Number(weekStart.slice(0, 4));
	const jan1 = `${year}-01-01`;
	const firstServiceWeek = serviceWeekStart(jan1);
	const dayMs = 86_400_000;
	const delta =
		(new Date(`${weekStart}T00:00:00Z`).getTime() -
			new Date(`${firstServiceWeek}T00:00:00Z`).getTime()) /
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

function presentCrossCraftLine(line: CrossCraftSummary['lines'][number]): PresentedCrossCraftLine {
	return {
		date: line.date,
		paidHours: formatUnits(line.paidUnits),
		ruralHours: formatUnits(line.ruralUnits),
		cityHours: formatUnits(line.cityUnits),
		baseRate: line.baseHourlyCents === null ? '—' : `${formatCents(line.baseHourlyCents)} / h`,
		estimated: formatCents(line.estimatedCents),
		status: GRIEVANCE_STATUS_LABEL[line.status],
		awarded: line.awardedCents === null ? null : formatCents(line.awardedCents),
		paid: line.paidCents === null ? null : formatCents(line.paidCents),
		paymentDate: line.paymentDate,
		paymentPayPeriod: line.paymentPayPeriod,
		notes: line.notes,
		invalidReason: line.invalidReason
	};
}

function presentCrossCraft(
	summary: CrossCraftSummary | null | undefined
): PresentedCrossCraft | null {
	if (!summary || summary.occurrences === 0) return null;
	return {
		occurrences: summary.occurrences,
		ruralHours: formatUnits(summary.ruralUnits),
		estimated: formatCents(summary.estimatedCents),
		potential: formatCents(summary.potentialCents),
		pending: formatCents(summary.pendingCents),
		awarded: formatCents(summary.awardedCents),
		paid: formatCents(summary.paidCents),
		lines: summary.lines.map(presentCrossCraftLine)
	};
}

function crossCraftForm(
	shift: Extract<TimelineRecord, { kind: 'shift' }>
): CrossCraftFormView | null {
	const pageId =
		typeof shift.pageId === 'string' && shift.pageId.trim() ? shift.pageId.trim() : null;
	if (!pageId) return null;
	const measured = measureShift(
		{
			date: shift.date,
			start: shift.start,
			end: shift.end,
			lunchMinutes: shift.lunchMinutes,
			lunchStart: shift.lunchStart
		},
		ruleFor(shift.date, CARRIER_PAY_RULES)
	);
	const assignment = shift.crossCraft;
	return {
		pageId,
		start: presentClockRing(shift.start),
		paidUnits: measured.paidUnits,
		enabled: Boolean(assignment),
		scope: assignment?.scope === 'partial' ? 'partial' : 'full',
		ruralHours:
			assignment?.scope === 'partial' && assignment.partialRuralUnits !== null
				? formatPostalHours(assignment.partialRuralUnits)
				: '',
		notes: assignment?.notes ?? '',
		multiplier: multiplierInput(assignment?.remedyMultiplierHundredths ?? 50),
		status: assignment?.status ?? 'unreviewed',
		awarded: moneyInputFromCents(assignment?.awardedCents ?? null),
		paid: moneyInputFromCents(assignment?.paidCents ?? null),
		paymentDate: assignment?.paymentDate ?? '',
		paymentPayPeriod: assignment?.paymentPayPeriod ?? ''
	};
}

/** A service day may contain both leave and work. Keep both pieces in the
 * dashboard instead of allowing the last piece to overwrite the first. */
function combineDay(parts: SettledDay[]): SettledDay | null {
	if (parts.length === 0) return null;
	const first = parts[0];
	const categories = { ...first.categories };
	for (const part of parts.slice(1)) {
		for (const key of Object.keys(categories) as (keyof CategoryUnits)[]) {
			categories[key] += part.categories[key];
		}
	}
	return {
		...first,
		paidUnits: parts.every((day) => day.paidUnits !== null)
			? parts.reduce((sum, day) => sum + (day.paidUnits ?? 0), 0)
			: null,
		grossCents: parts.every((day) => day.grossCents !== null)
			? parts.reduce((sum, day) => sum + (day.grossCents ?? 0), 0)
			: null,
		reasons: [...new Set(parts.flatMap((day) => day.reasons))],
		verified: parts.every((day) => day.verified),
		categories,
		payLines: parts.flatMap((day) => day.payLines),
		amazon: parts.some((day) => day.amazon),
		crossCraft: parts.find((day) => day.crossCraft)?.crossCraft
	};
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
		selectedWeekInput ??
			projection.currentWeek?.weekStart ??
			projection.settledWeeks.at(-1)?.weekStart ??
			'2026-01-03'
	);
	const selectedEnd = serviceWeekEnd(selectedStart);
	const selected =
		projection.settledWeeks.find((week) => week.weekStart === selectedStart) ??
		({
			weekStart: selectedStart,
			weekEnd: selectedEnd,
			role:
				selectedStart > (projection.currentWeek?.weekStart ?? selectedStart)
					? 'future'
					: 'completed',
			included: false,
			source: null,
			reasons: ['undocumented'],
			paidUnits: null,
			workedUnits: null,
			grossCents: null,
			verifiedCents: 0,
			estimatedCents: 0,
			categories: {
				straight: 0,
				overtime: 0,
				penalty: 0,
				extended: 0,
				sunday: 0,
				night: 0,
				christmas: 0
			},
			days: [],
			amazon: { assignments: 0, knownShifts: 0, paidUnits: 0, grossCents: 0 }
		} as const);
	const dayByDate = new Map<string, SettledDay[]>();
	for (const day of selected.days) {
		const parts = dayByDate.get(day.date) ?? [];
		parts.push(day);
		dayByDate.set(day.date, parts);
	}
	const sourceByDate = new Map<string, TimelineRecord[]>();
	for (const record of records) {
		const current = sourceByDate.get(record.date);
		if (current) current.push(record);
		else sourceByDate.set(record.date, [record]);
	}
	const days: DashboardDay[] = [];
	let running = 0;
	let partialUnits = 0;
	let partialWorkedUnits = 0;
	let leaveUnits = 0;
	let partialGross = 0;
	let incompleteCount = 0;
	let pricedDayCount = 0;
	for (let offset = 0; offset < 7; offset += 1) {
		const date = addCalendarDays(selectedStart, offset);
		const parts = dayByDate.get(date) ?? [];
		const day = combineDay(parts);
		const source = sourceByDate.get(date) ?? [];
		const shifts = source.filter(
			(entry): entry is Extract<TimelineRecord, { kind: 'shift' }> => entry.kind === 'shift'
		);
		const start = shifts.length === 1 ? shifts[0].start : shifts.length > 1 ? 'multi' : null;
		const end = shifts.length === 1 ? shifts[0].end : shifts.length > 1 ? 'multi' : null;
		const lunchMinutes =
			shifts.length === 1
				? shifts[0].lunchMinutes
				: shifts.length > 1
					? shifts.reduce((sum, shift) => sum + (shift.lunchMinutes ?? 0), 0)
					: null;
		const leaves = parts.filter((part) => part.isPaidLeave);
		const worked = parts.filter((part) => !part.isPaidLeave);
		const leave =
			leaves.length > 0 && leaves.every((part) => part.paidUnits !== null)
				? leaves.reduce((sum, part) => sum + (part.paidUnits ?? 0), 0)
				: null;
		const units =
			worked.length > 0
				? worked.every((part) => part.paidUnits !== null)
					? worked.reduce((sum, part) => sum + (part.paidUnits ?? 0), 0)
					: null
				: leave !== null
					? 0
					: null;
		if (leave !== null) leaveUnits += leave;
		const reasons = day?.reasons ?? (shifts.length > 0 ? [] : ['undocumented']);
		const complete =
			Boolean(day) &&
			reasons.length === 0 &&
			day?.paidUnits !== null &&
			day?.paidUnits !== undefined &&
			day.grossCents !== null &&
			day.grossCents !== undefined;
		if (!complete && (shifts.length > 0 || (day?.reasons.length ?? 0) > 0)) incompleteCount += 1;
		if (units !== null) {
			running += units;
			partialWorkedUnits += units;
		}
		partialUnits += day?.paidUnits ?? 0;
		if (day?.grossCents !== null && day?.grossCents !== undefined) {
			partialGross += day.grossCents;
			pricedDayCount += 1;
		}
		const cats = day?.categories ?? {
			straight: 0,
			overtime: 0,
			penalty: 0,
			extended: 0,
			sunday: 0,
			night: 0,
			christmas: 0
		};
		const payLines = (day?.payLines ?? []).map((line) => ({
			kind: line.kind,
			label: line.label,
			hours: formatUnits(line.units),
			gross: formatCents(line.cents),
			rateNote: line.rateNote
		}));
		const warn = dayWarning(reasons);
		const privateNotes = shifts
			.map((shift) => ({
				pageId:
					typeof shift.pageId === 'string' && shift.pageId.trim() ? shift.pageId.trim() : null,
				text: shift.privateNote?.trim() ? shift.privateNote.trim() : '',
				start: presentClockRing(shift.start)
			}))
			.filter((note) => note.pageId !== null || note.text.length > 0);
		const journalShift = shifts.find(
			(shift) => typeof shift.pageId === 'string' && shift.pageId.trim()
		);
		const fieldJournal = journalShift
			? {
					pageId: journalShift.pageId!.trim(),
					miles:
						typeof journalShift.miles === 'number' && Number.isFinite(journalShift.miles)
							? journalShift.miles
							: null,
					weightLbs:
						typeof journalShift.weightLbs === 'number' && Number.isFinite(journalShift.weightLbs)
							? journalShift.weightLbs
							: null,
					publishPublic: journalShift.publishPublic === true
				}
			: null;
		days.push({
			date,
			label: dayLabel(date),
			start: presentClockRing(start),
			end: presentClockRing(end),
			lunchMinutes,
			mealHours: presentMealHours(lunchMinutes),
			workedHours: units === null ? null : formatUnits(units),
			paidLeaveHours: leave === null ? null : formatUnits(leave),
			cumulativeHours: units === null ? null : formatUnits(running),
			gross:
				day?.grossCents === null || day?.grossCents === undefined
					? null
					: formatCents(day.grossCents),
			reasons,
			verified: day?.verified ?? false,
			complete,
			warning: warn.warning,
			warningDetail: warn.detail,
			amazon: day?.amazon ?? shifts.some((shift) => shift.amazon === true),
			categories: categories(cats),
			payLines,
			timeline: timelineSegments(cats),
			premiums: payLines
				.filter(
					(line) => line.kind === 'sunday' || line.kind === 'night' || line.kind === 'christmas'
				)
				.map((line) => ({
					label: line.label,
					hours: line.hours,
					gross: line.gross
				})),
			privateNotes,
			hasPrivateNote: shifts.some((shift) => Boolean(shift.privateNote?.trim())),
			fieldJournal,
			crossCraft: presentCrossCraft(day?.crossCraft),
			crossCraftForms: shifts.flatMap((shift) => {
				const form = crossCraftForm(shift);
				return form ? [form] : [];
			})
		});
	}
	const engineHours = selected.workedUnits;
	const enginePaidHours = selected.paidUnits;
	const engineGross = selected.grossCents;
	const hasKnownTotals =
		(engineHours !== null && engineGross !== null) || partialUnits > 0 || pricedDayCount > 0;
	/** Incomplete shifts were left out of the engine total — never present that as a full week. */
	const partialTotals = incompleteCount > 0 && hasKnownTotals;
	const weekHours =
		engineHours !== null
			? formatUnits(engineHours)
			: partialWorkedUnits > 0
				? formatUnits(partialWorkedUnits)
				: null;
	const weekGross =
		engineGross !== null
			? formatCents(engineGross)
			: pricedDayCount > 0
				? formatCents(partialGross)
				: null;
	const partialNote = partialTotals
		? `Partial total — ${incompleteCount} incomplete day${incompleteCount === 1 ? '' : 's'} excluded from weekly gross.`
		: null;
	const selectedPeriod = uspsPayPeriod(selectedStart);
	const payPeriodWeek1 =
		selectedPeriod.week === 1 ? selectedStart : addCalendarDays(selectedStart, -7);
	const payPeriodWeekStarts = [payPeriodWeek1, addCalendarDays(payPeriodWeek1, 7)];
	const historyByStart = new Map(projection.history.map((week) => [week.weekStart, week]));
	const settledByStart = new Map(projection.settledWeeks.map((week) => [week.weekStart, week]));
	let payPeriodGrossCents = 0;
	let payPeriodWeekCount = 0;
	for (const weekStart of payPeriodWeekStarts) {
		const verified = historyByStart.get(weekStart);
		if (verified) {
			payPeriodGrossCents += verified.grossCents;
			payPeriodWeekCount += 1;
			continue;
		}
		const settled = settledByStart.get(weekStart);
		if (settled?.grossCents !== null && settled?.grossCents !== undefined) {
			payPeriodGrossCents += settled.grossCents;
			payPeriodWeekCount += 1;
		}
	}
	const payPeriodGross = payPeriodWeekCount === 0 ? null : payPeriodGrossCents;
	const crossParts: CrossCraftSummary[] = [];
	let crossCraftGrossReady = true;
	for (const weekStart of payPeriodWeekStarts) {
		const settled = settledByStart.get(weekStart);
		const verified = historyByStart.get(weekStart);
		const counted =
			Boolean(verified) || (settled?.grossCents !== null && settled?.grossCents !== undefined);
		if (!settled) continue;
		for (const settledDay of settled.days) {
			if (!settledDay.crossCraft || settledDay.crossCraft.occurrences === 0) continue;
			crossParts.push(settledDay.crossCraft);
			if (!counted) crossCraftGrossReady = false;
		}
	}
	const mergedCrossCraft = mergeCrossCraftSummaries(crossParts);
	const presentedCrossCraft = presentCrossCraft(mergedCrossCraft);
	const payPeriodCrossCraft = presentedCrossCraft
		? {
				...presentedCrossCraft,
				contractualGross: payPeriodGross === null ? null : formatCents(payPeriodGross),
				potentialGross:
					payPeriodGross === null || !crossCraftGrossReady
						? null
						: formatCents(payPeriodGross + (mergedCrossCraft?.potentialCents ?? 0))
			}
		: null;
	const progressUnits = selected.paidUnits ?? (partialTotals ? partialUnits : 0);
	const thresholds = [4000, 5600, 6000];
	const nextThreshold = thresholds.find((value) => progressUnits < value);
	const decemberPenaltyExcluded = penaltyExcluded(selectedStart);
	return {
		audit: projection.audit,
		auditCsv: payAuditCsv(projection.audit),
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
			weekHours,
			weekPaidHours:
				enginePaidHours !== null
					? formatUnits(enginePaidHours)
					: partialUnits > 0
						? formatUnits(partialUnits)
						: null,
			weekLeaveHours: leaveUnits > 0 ? formatUnits(leaveUnits) : null,
			weekGross,
			partialTotals,
			partialNote,
			payPeriodGross: payPeriodGross === null ? null : formatCents(payPeriodGross),
			payPeriodCrossCraft,
			thresholds: {
				progressUnits,
				next:
					nextThreshold === undefined
						? null
						: {
								label: `${formatUnits(nextThreshold)} hours`,
								remaining: formatUnits(nextThreshold - progressUnits)
							},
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
			? 'Straight time and rural compensation estimates use the posted regular hourly pay. Overtime, penalty, and Sunday premium divide the full-time annual salary by 2,080 and round the line total, not the hourly premium. The displayed contractual premium basis is rounded for reference. Work on December 25 adds half the straight-time rate for up to 8.00 hours. Other holidays do not add holiday-worked pay.'
			: null,
		rates: rates
			.toSorted((left, right) => left.effective.localeCompare(right.effective))
			.map((rate) => {
				const premiumBasis =
					rate.annualSalaryCents !== undefined
						? roundDiv(rate.annualSalaryCents, 2080)
						: (rate.baseHourlyCents ?? null);
				return {
					name: rate.name || 'Pay rate',
					effective: rate.effective,
					payStep: rate.payStep || '',
					hourly: formatCents(rate.hourlyCents),
					baseHourly:
						premiumBasis !== null && premiumBasis !== rate.hourlyCents
							? formatCents(premiumBasis)
							: null,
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
	const note = [
		omitted > 0 ? 'Hours exclude incomplete Amazon tours.' : '',
		grossWithheld ? 'Gross unavailable until tours can be priced.' : ''
	]
		.filter(Boolean)
		.join(' ');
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
