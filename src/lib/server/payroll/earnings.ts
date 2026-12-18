import { addCalendarDays } from '$lib/journal/mileage';
import {
	summarizeShiftCrossCraft,
	type CrossCraftAssignment,
	type CrossCraftSummary
} from '$lib/payroll/cross-craft';
import { UNITS_PER_DAY, parseClock, serviceWeekEnd, serviceWeekStart, type Range } from './clock';
import {
	CHRISTMAS_WORKED_CAP_UNITS,
	FTR_HOURS_PER_YEAR,
	earningsCents,
	higherFraction,
	premiumCents,
	multiplierFor,
	rateFor,
	ruleFor,
	sameFraction,
	straightFraction,
	type Fraction,
	type PayrollSchedule,
	type RateEntry
} from './parameters';
import { measureShift, type TourUnit } from './shift';
import { isAmazonTour } from './amazon';

export type TimelineRecord =
	| {
			kind: 'shift';
			date: string;
			start: string | null;
			end: string | null;
			lunchMinutes: number | null;
			lunchStart: string | null;
			reconciledCents?: number;
			/** Explicit Amazon assignment (including weekday parcel work); Sunday tours also qualify. */
			amazon?: boolean;
			/** Notion page id when the row came from Carrier's Log. Used only for note writes. */
			pageId?: string | null;
			/**
			 * Carrier's Log `Private Note` plain text. Documentation only —
			 * never feeds clock rings, categories, or gross.
			 */
			privateNote?: string | null;
			/** Optional Miles Walked. Null means missing — never treat as zero. */
			miles?: number | null;
			/** Optional Weight Lbs weigh-in. Null means missing — never treat as zero. */
			weightLbs?: number | null;
			/** Publish Public checkbox for the Field Journal. */
			publishPublic?: boolean;
			/**
			 * Rural cross-craft assignment. Absent on older rows and on city-only
			 * tours. Full-shift rural hours are derived from paid work, not stored.
			 * The remedy is not part of contractual gross.
			 */
			crossCraft?: CrossCraftAssignment;
	  }
	| {
			kind: 'paid-leave';
			date: string;
			paidUnits: number;
			reconciledCents?: number;
	  }
	| { kind: 'non-working'; date: string };

export type CategoryUnits = {
	straight: number;
	overtime: number;
	penalty: number;
	extended: number;
	sunday: number;
	night: number;
	christmas: number;
};

export type AmazonTally = {
	assignments: number;
	knownShifts: number;
	paidUnits: number;
	/** Null when any Amazon assignment could not be priced. Zero is a real empty total. */
	grossCents: number | null;
};

export type DayPayKind =
	'straight' | 'overtime' | 'penalty' | 'extended' | 'sunday' | 'night' | 'christmas';

/** One allocated pay line for a settled day, priced by the payroll engine. */
export type DayPayLine = {
	kind: DayPayKind;
	label: string;
	units: number;
	cents: number;
	/** Human-readable rate used for this line. */
	rateNote: string;
};

export type SettledDay = {
	date: string;
	/** Paid leave is not a work tour. */
	isPaidLeave: boolean;
	paidUnits: number | null;
	grossCents: number | null;
	reasons: string[];
	verified: boolean;
	/** Pay categories allocated by the weekly engine for this service day. */
	categories: CategoryUnits;
	payLines: DayPayLine[];
	/** True when any shift on this day has Amazon Delivery checked. */
	amazon: boolean;
	/** Separate from grossCents. Null when the day has no enabled cross-craft tour. */
	crossCraft?: CrossCraftSummary | null;
};

export type SettledWeek = {
	weekStart: string;
	weekEnd: string;
	role: 'completed' | 'current' | 'future';
	included: boolean;
	source: 'verified' | 'estimated' | null;
	reasons: string[];
	paidUnits: number | null;
	workedUnits: number | null;
	grossCents: number | null;
	verifiedCents: number;
	estimatedCents: number;
	categories: CategoryUnits;
	days: SettledDay[];
	amazon: AmazonTally;
};

type Bucket = Map<
	string,
	{ units: number; fraction: Fraction; hourlyCents?: number; annualSalaryCents?: number }
>;

function emptyCategories(): CategoryUnits {
	return { straight: 0, overtime: 0, penalty: 0, extended: 0, sunday: 0, night: 0, christmas: 0 };
}

const SUNDAY_FRACTION: Fraction = { numerator: 5, denominator: 4 };
const QUARTER_FRACTION: Fraction = { numerator: 1, denominator: 4 };
const HALF_FRACTION: Fraction = { numerator: 1, denominator: 2 };

function blankDay(
	date: string,
	patch: Partial<SettledDay> & Pick<SettledDay, 'paidUnits' | 'grossCents' | 'reasons' | 'verified'>
): SettledDay {
	return {
		date,
		isPaidLeave: false,
		categories: emptyCategories(),
		payLines: [],
		amazon: false,
		...patch
	};
}

const PAY_KIND_LABEL: Record<DayPayKind, string> = {
	straight: 'Straight time',
	overtime: 'Overtime',
	penalty: 'Penalty overtime',
	extended: 'Extended overtime',
	sunday: 'Sunday premium',
	night: 'Night differential',
	christmas: 'Christmas worked'
};

function kindFromFraction(fraction: Fraction, nightFlat: boolean): DayPayKind {
	if (nightFlat) return 'night';
	if (sameFraction(fraction, straightFraction())) return 'straight';
	if (sameFraction(fraction, { numerator: 3, denominator: 2 })) return 'overtime';
	if (sameFraction(fraction, { numerator: 2, denominator: 1 })) return 'penalty';
	if (sameFraction(fraction, { numerator: 5, denominator: 2 })) return 'extended';
	if (sameFraction(fraction, SUNDAY_FRACTION) || sameFraction(fraction, QUARTER_FRACTION)) {
		return 'sunday';
	}
	if (sameFraction(fraction, HALF_FRACTION)) return 'christmas';
	return 'straight';
}

function payLinesFromBucket(bucket: Bucket, nightDifferentialCents: number): DayPayLine[] {
	const merged = new Map<DayPayKind, { units: number; cents: number; rateNote: string }>();
	for (const entry of bucket.values()) {
		const nightFlat =
			entry.hourlyCents !== undefined && entry.hourlyCents === nightDifferentialCents;
		const kind = kindFromFraction(entry.fraction, nightFlat);
		const cents =
			entry.annualSalaryCents === undefined
				? earningsCents(entry.units, entry.hourlyCents ?? 0, entry.fraction)
				: premiumCents(entry.units, entry.annualSalaryCents, entry.fraction);
		const rateNote =
			entry.annualSalaryCents === undefined
				? `${formatRateCents(entry.hourlyCents ?? 0)} × ${entry.fraction.numerator}/${entry.fraction.denominator}`
				: `annual÷2080 × ${entry.fraction.numerator}/${entry.fraction.denominator}`;
		const current = merged.get(kind);
		if (current) {
			current.units += entry.units;
			current.cents += cents;
		} else {
			merged.set(kind, { units: entry.units, cents, rateNote });
		}
	}
	const order: DayPayKind[] = [
		'straight',
		'overtime',
		'penalty',
		'extended',
		'sunday',
		'night',
		'christmas'
	];
	return order
		.filter((kind) => merged.has(kind))
		.map((kind) => {
			const row = merged.get(kind)!;
			return {
				kind,
				label: PAY_KIND_LABEL[kind],
				units: row.units,
				cents: row.cents,
				rateNote: row.rateNote
			};
		});
}

function formatRateCents(cents: number): string {
	const dollars = Math.floor(cents / 100);
	const remainder = String(cents % 100).padStart(2, '0');
	return `$${dollars}.${remainder}`;
}

export function emptyAmazonTally(): AmazonTally {
	return { assignments: 0, knownShifts: 0, paidUnits: 0, grossCents: 0 };
}

function straightLike(fraction: Fraction): boolean {
	return sameFraction(fraction, straightFraction()) || sameFraction(fraction, SUNDAY_FRACTION);
}

/**
 * Straight time uses the PTF rate. Overtime uses the base rate.
 * Sunday premium is an extra quarter of the base rate and does not include
 * the holiday portion. When the base rate is the straight rate, Sunday stays
 * one 5/4 calculation so the rounding matches a single hourly rate.
 * Christmas-worked pay is an extra half of the straight-time rate.
 */
function addUnitPay(bucket: Bucket, fraction: Fraction, rate: RateEntry, christmas: boolean): void {
	const annual = rate.annualSalaryCents;
	const postedIsBase = annual === undefined || annual === rate.hourlyCents * FTR_HOURS_PER_YEAR;
	if (!straightLike(fraction)) {
		if (annual !== undefined && !postedIsBase) rememberAnnual(bucket, fraction, 1, annual);
		else rememberPosted(bucket, fraction, 1, rate.baseHourlyCents ?? rate.hourlyCents);
	} else if (postedIsBase) {
		rememberPosted(bucket, fraction, 1, rate.hourlyCents);
	} else {
		rememberPosted(bucket, straightFraction(), 1, rate.hourlyCents);
		if (sameFraction(fraction, SUNDAY_FRACTION) && annual !== undefined) {
			rememberAnnual(bucket, QUARTER_FRACTION, 1, annual);
		}
	}
	if (christmas) rememberPosted(bucket, HALF_FRACTION, 1, rate.hourlyCents);
}

function addCategory(categories: CategoryUnits, fraction: Fraction, units: number): void {
	if (sameFraction(fraction, straightFraction())) categories.straight += units;
	else if (sameFraction(fraction, { numerator: 3, denominator: 2 })) categories.overtime += units;
	else if (sameFraction(fraction, { numerator: 2, denominator: 1 })) categories.penalty += units;
	else if (sameFraction(fraction, { numerator: 5, denominator: 2 })) categories.extended += units;
	else if (sameFraction(fraction, { numerator: 5, denominator: 4 })) categories.sunday += units;
}

function rememberPosted(
	bucket: Bucket,
	fraction: Fraction,
	units: number,
	hourlyCents: number
): void {
	const key = `posted:${hourlyCents}:${fraction.numerator}/${fraction.denominator}`;
	const current = bucket.get(key);
	if (current) current.units += units;
	else bucket.set(key, { units, hourlyCents, fraction });
}

function rememberAnnual(
	bucket: Bucket,
	fraction: Fraction,
	units: number,
	annualSalaryCents: number
): void {
	const key = `annual:${annualSalaryCents}:${fraction.numerator}/${fraction.denominator}`;
	const current = bucket.get(key);
	if (current) current.units += units;
	else bucket.set(key, { units, annualSalaryCents, fraction });
}

function bucketCents(bucket: Bucket): number {
	let cents = 0;
	for (const entry of bucket.values()) {
		cents +=
			entry.annualSalaryCents === undefined
				? earningsCents(entry.units, entry.hourlyCents ?? 0, entry.fraction)
				: premiumCents(entry.units, entry.annualSalaryCents, entry.fraction);
	}
	return cents;
}

function clockSpan(startText: string | null, endText: string | null): Range | null {
	if (!startText || !endText) return null;
	const start = parseClock(startText);
	const end = parseClock(endText);
	if (start === null || end === null) return null;
	return { start, end: end <= start ? end + UNITS_PER_DAY : end };
}

function rangesOverlap(left: Range, right: Range): boolean {
	return left.start < right.end && right.start < left.end;
}

function dayCrossCraft(
	measurements: readonly {
		shift: Extract<TimelineRecord, { kind: 'shift' }>;
		measurement: { paidUnits: number | null };
	}[],
	rate: RateEntry | null
): CrossCraftSummary | null {
	const shifts = measurements.flatMap((entry) => {
		if (!entry.shift.crossCraft) return [];
		return [
			{
				date: entry.shift.date,
				paidUnits: entry.measurement.paidUnits,
				assignment: entry.shift.crossCraft,
				baseHourlyCents: rate?.hourlyCents ?? null
			}
		];
	});
	return summarizeShiftCrossCraft(shifts);
}

type DayDraft = {
	date: string;
	month: number;
	records: TimelineRecord[];
};

function draftDays(records: readonly TimelineRecord[]): Map<string, DayDraft> {
	const days = new Map<string, DayDraft>();
	for (const record of records) {
		const existing = days.get(record.date);
		if (existing) existing.records.push(record);
		else
			days.set(record.date, {
				date: record.date,
				month: Number(record.date.slice(5, 7)),
				records: [record]
			});
	}
	return days;
}

function confirmedOff(weekStart: string, drafts: readonly DayDraft[]): boolean {
	if (drafts.length !== 7) return false;
	for (let offset = 0; offset < 7; offset += 1) {
		const date = addCalendarDays(weekStart, offset);
		const draft = drafts.find((day) => day.date === date);
		if (!draft || draft.records.some((record) => record.kind !== 'non-working')) return false;
	}
	return true;
}

function roleFor(weekStart: string, today: string): SettledWeek['role'] {
	const weekEnd = serviceWeekEnd(weekStart);
	if (today < weekStart) return 'future';
	if (today > weekEnd) return 'completed';
	return 'current';
}

type PaidUnit = TourUnit & { amazon: boolean };

type WorkPiece = {
	date: string;
	month: number;
	rate: RateEntry | null;
	rule: NonNullable<ReturnType<typeof ruleFor>>;
	tour: PaidUnit[];
	nightUnits: number;
	amazonNightUnits: number;
	reconciledCents?: number;
	crossCraft: CrossCraftSummary | null;
};

type LeavePiece = {
	date: string;
	units: number;
	rate: RateEntry | null;
	reconciledCents?: number;
};

function settleWeek(
	weekStart: string,
	drafts: readonly DayDraft[],
	today: string,
	schedule: PayrollSchedule
): SettledWeek {
	const weekEnd = serviceWeekEnd(weekStart);
	const role = roleFor(weekStart, today);
	const reasons = new Set<string>();
	const categories = emptyCategories();
	const amazon = emptyAmazonTally();
	let amazonUnpriced = false;
	const off = confirmedOff(weekStart, drafts);
	const days: SettledDay[] = [];
	const work: WorkPiece[] = [];
	const leave: LeavePiece[] = [];
	let blocked = false;

	for (const draft of [...drafts].sort((left, right) => left.date.localeCompare(right.date))) {
		const rule = ruleFor(draft.date, schedule.rules);
		const rate = rateFor(draft.date, schedule.rates);
		const shifts = draft.records.filter((record) => record.kind === 'shift');
		const leaves = draft.records.filter((record) => record.kind === 'paid-leave');
		const offs = draft.records.filter((record) => record.kind === 'non-working');
		if ((shifts.length > 0 || leaves.length > 0) && !rule) {
			reasons.add('no-pay-rule');
			blocked = true;
		}
		if (shifts.length > 0 && offs.length > 0) {
			reasons.add('contradictory-attendance');
			blocked = true;
		}

		const spans = shifts.map((shift) => clockSpan(shift.start, shift.end));
		const knownSpans = spans.filter((span): span is Range => span !== null);
		const overlapping = knownSpans.some((span, index) =>
			knownSpans.slice(index + 1).some((other) => rangesOverlap(span, other))
		);
		if (overlapping) {
			reasons.add('overlapping-shifts');
			blocked = true;
		}

		const measurements = shifts.map((shift) => ({
			shift,
			measurement: measureShift(
				{
					date: shift.date,
					start: shift.start,
					end: shift.end,
					lunchMinutes: shift.lunchMinutes,
					lunchStart: shift.lunchStart
				},
				rule
			)
		}));
		for (const entry of measurements) {
			if (!isAmazonTour(entry.shift)) continue;
			amazon.assignments += 1;
			if (entry.measurement.paidUnits === null) amazonUnpriced = true;
			else {
				amazon.knownShifts += 1;
				amazon.paidUnits += entry.measurement.paidUnits;
			}
			if (entry.measurement.status !== 'complete' || !entry.measurement.tour) amazonUnpriced = true;
		}
		const dayBroken = measurements.some(
			(entry) => entry.measurement.status !== 'complete' || !entry.measurement.tour
		);
		const crossCraft = dayCrossCraft(measurements, rate);
		if (dayBroken || overlapping || !rule) {
			if (shifts.some((shift) => isAmazonTour(shift))) amazonUnpriced = true;
			if (shifts.length > 0) {
				const dayReasons = [...new Set(measurements.flatMap((entry) => entry.measurement.reasons))];
				for (const reason of dayReasons) reasons.add(reason);
				blocked = true;
				const reconciled = measurements.every((entry) => entry.shift.reconciledCents !== undefined)
					? measurements.reduce((sum, entry) => sum + (entry.shift.reconciledCents ?? 0), 0)
					: undefined;
				const knownPaid = measurements.every((entry) => entry.measurement.paidUnits !== null)
					? measurements.reduce((sum, entry) => sum + (entry.measurement.paidUnits ?? 0), 0)
					: null;
				days.push(
					blankDay(draft.date, {
						paidUnits: knownPaid,
						grossCents: reconciled ?? null,
						reasons: dayReasons.length > 0 ? dayReasons : [...reasons],
						verified: reconciled !== undefined,
						amazon: shifts.some((shift) => isAmazonTour(shift)),
						...(crossCraft ? { crossCraft } : {})
					})
				);
			}
		} else if (shifts.length > 0) {
			const ordered = [...measurements].sort((left, right) => {
				const leftStart = clockSpan(left.shift.start, left.shift.end)?.start ?? 0;
				const rightStart = clockSpan(right.shift.start, right.shift.end)?.start ?? 0;
				return leftStart - rightStart;
			});
			const reconciled = ordered.every((entry) => entry.shift.reconciledCents !== undefined)
				? ordered.reduce((sum, entry) => sum + (entry.shift.reconciledCents ?? 0), 0)
				: undefined;
			work.push({
				date: draft.date,
				month: draft.month,
				rate,
				rule,
				tour: ordered.flatMap((entry) =>
					(entry.measurement.tour ?? []).map((unit) => ({
						sunday: unit.sunday,
						christmas: unit.christmas,
						amazon: isAmazonTour(entry.shift)
					}))
				),
				nightUnits: ordered.reduce((sum, entry) => sum + (entry.measurement.nightUnits ?? 0), 0),
				amazonNightUnits: ordered.reduce(
					(sum, entry) =>
						sum + (isAmazonTour(entry.shift) ? (entry.measurement.nightUnits ?? 0) : 0),
					0
				),
				reconciledCents: reconciled,
				crossCraft: dayCrossCraft(ordered, rate)
			});
		}

		for (const leaveDay of leaves) {
			if (
				!Number.isInteger(leaveDay.paidUnits) ||
				leaveDay.paidUnits < 0 ||
				leaveDay.paidUnits > UNITS_PER_DAY
			) {
				reasons.add('invalid-leave');
				blocked = true;
				days.push(
					blankDay(draft.date, {
						isPaidLeave: true,
						paidUnits: null,
						grossCents: null,
						reasons: ['invalid-leave'],
						verified: false
					})
				);
				continue;
			}
			leave.push({
				date: draft.date,
				units: leaveDay.paidUnits,
				rate,
				reconciledCents: leaveDay.reconciledCents
			});
		}

		if (shifts.length === 0 && leaves.length === 0) {
			days.push(
				blankDay(draft.date, {
					paidUnits: 0,
					grossCents: 0,
					reasons: [],
					verified: true
				})
			);
		}
	}

	let paidUnits = 0;
	let workedUnits = 0;
	let verifiedCents = 0;
	let grossKnown = true;
	let weekCursor = 0;
	let weekSunday = 0;
	const weekBucket: Bucket = new Map();
	const dates = [
		...new Set([...leave.map((day) => day.date), ...work.map((day) => day.date)])
	].sort();

	for (const date of dates) {
		let dayOffset = 0;
		for (const day of leave.filter((item) => item.date === date)) {
			paidUnits += day.units;
			weekCursor += day.units;
			dayOffset += day.units;
			categories.straight += day.units;
			if (day.reconciledCents !== undefined) {
				verifiedCents += day.reconciledCents;
				days.push(
					blankDay(day.date, {
						isPaidLeave: true,
						paidUnits: day.units,
						grossCents: day.reconciledCents,
						reasons: [],
						verified: true,
						categories: { ...emptyCategories(), straight: day.units }
					})
				);
				continue;
			}
			if (!day.rate) {
				reasons.add('rate-unconfigured');
				grossKnown = false;
				days.push(
					blankDay(day.date, {
						isPaidLeave: true,
						paidUnits: day.units,
						grossCents: null,
						reasons: ['rate-unconfigured'],
						verified: false,
						categories: { ...emptyCategories(), straight: day.units }
					})
				);
				continue;
			}
			rememberPosted(weekBucket, straightFraction(), day.units, day.rate.hourlyCents);
			const leaveCents = earningsCents(day.units, day.rate.hourlyCents, straightFraction());
			days.push(
				blankDay(day.date, {
					isPaidLeave: true,
					paidUnits: day.units,
					grossCents: leaveCents,
					reasons: [],
					verified: false,
					categories: { ...emptyCategories(), straight: day.units },
					payLines: [
						{
							kind: 'straight',
							label: 'Paid leave',
							units: day.units,
							cents: leaveCents,
							rateNote: `${formatRateCents(day.rate.hourlyCents)} × 1/1`
						}
					]
				})
			);
		}

		const day = work.find((item) => item.date === date);
		if (!day) continue;
		paidUnits += day.tour.length;
		workedUnits += day.tour.length;
		const dayBucket: Bucket = new Map();
		const amazonBucket: Bucket = new Map();
		const dayCategories = emptyCategories();
		let sundaySeen = 0;
		let christmasSeen = 0;
		let amazonUnits = 0;
		day.tour.forEach((unit, index) => {
			let fraction = higherFraction(
				multiplierFor(dayOffset + index, day.rule, 'day', day.month),
				multiplierFor(weekCursor, day.rule, 'week', day.month)
			);
			addCategory(categories, fraction, 1);
			addCategory(dayCategories, fraction, 1);
			const sundayPremium =
				unit.sunday &&
				sundaySeen < day.rule.sundayCapUnits &&
				weekSunday < day.rule.sundayWeekCapUnits &&
				straightLike(fraction);
			if (sundayPremium) {
				sundaySeen += 1;
				weekSunday += 1;
				categories.sunday += 1;
				dayCategories.sunday += 1;
				fraction = higherFraction(fraction, day.rule.sunday);
			}
			const christmas =
				unit.christmas && straightLike(fraction) && christmasSeen < CHRISTMAS_WORKED_CAP_UNITS;
			if (christmas) {
				christmasSeen += 1;
				categories.christmas += 1;
				dayCategories.christmas += 1;
			}
			weekCursor += 1;
			if (day.rate && day.reconciledCents === undefined) {
				addUnitPay(dayBucket, fraction, day.rate, christmas);
				addUnitPay(weekBucket, fraction, day.rate, christmas);
				if (unit.amazon) addUnitPay(amazonBucket, fraction, day.rate, christmas);
			}
			if (unit.amazon) amazonUnits += 1;
		});
		categories.night += day.nightUnits;
		dayCategories.night += day.nightUnits;
		const dayAmazon = amazonUnits > 0;
		if (amazonUnits > 0 && !day.rate) amazonUnpriced = true;
		if (day.reconciledCents !== undefined) {
			verifiedCents += day.reconciledCents;
			if (amazonUnits > 0) {
				if (amazonUnits === day.tour.length) {
					if (amazon.grossCents !== null) amazon.grossCents += day.reconciledCents;
				} else amazonUnpriced = true;
			}
			days.push(
				blankDay(day.date, {
					paidUnits: day.tour.length,
					grossCents: day.reconciledCents,
					reasons: [],
					verified: true,
					categories: dayCategories,
					amazon: dayAmazon,
					...(day.crossCraft ? { crossCraft: day.crossCraft } : {})
				})
			);
			continue;
		}
		if (!day.rate) {
			reasons.add('rate-unconfigured');
			grossKnown = false;
			days.push(
				blankDay(day.date, {
					paidUnits: day.tour.length,
					grossCents: null,
					reasons: ['rate-unconfigured'],
					verified: false,
					categories: dayCategories,
					amazon: dayAmazon,
					...(day.crossCraft ? { crossCraft: day.crossCraft } : {})
				})
			);
			continue;
		}
		if (day.nightUnits > 0) {
			rememberPosted(
				dayBucket,
				straightFraction(),
				day.nightUnits,
				day.rate.nightDifferentialCents
			);
			rememberPosted(
				weekBucket,
				straightFraction(),
				day.nightUnits,
				day.rate.nightDifferentialCents
			);
		}
		if (amazonUnits > 0 && amazon.grossCents !== null) {
			const amazonNight =
				day.amazonNightUnits > 0
					? earningsCents(day.amazonNightUnits, day.rate.nightDifferentialCents, straightFraction())
					: 0;
			amazon.grossCents += bucketCents(amazonBucket) + amazonNight;
		}
		days.push(
			blankDay(day.date, {
				paidUnits: day.tour.length,
				grossCents: bucketCents(dayBucket),
				reasons: [],
				verified: false,
				categories: dayCategories,
				payLines: payLinesFromBucket(dayBucket, day.rate.nightDifferentialCents),
				amazon: dayAmazon,
				...(day.crossCraft ? { crossCraft: day.crossCraft } : {})
			})
		);
	}
	const estimatedCents = bucketCents(weekBucket);

	const documented = work.length > 0 || leave.length > 0 || off;
	if (!documented) reasons.add('undocumented');
	const included = role === 'completed' && !blocked && grossKnown && documented;
	const calculated =
		work.some((day) => day.reconciledCents === undefined) ||
		leave.some((day) => day.reconciledCents === undefined);
	const source = !documented || !grossKnown ? null : calculated ? 'estimated' : 'verified';
	days.sort((left, right) => left.date.localeCompare(right.date));
	const priced = documented && grossKnown;

	return {
		weekStart,
		weekEnd,
		role,
		included,
		source: priced ? source : null,
		reasons: [...reasons],
		paidUnits: priced ? paidUnits : null,
		workedUnits: priced ? workedUnits : null,
		grossCents: priced ? verifiedCents + estimatedCents : null,
		verifiedCents: priced ? verifiedCents : 0,
		estimatedCents: priced ? estimatedCents : 0,
		categories,
		days,
		amazon: {
			...amazon,
			grossCents: amazonUnpriced ? null : amazon.grossCents
		}
	};
}

export function settleTimeline(
	records: readonly TimelineRecord[],
	today: string,
	schedule: PayrollSchedule
): SettledWeek[] {
	const byWeek = new Map<string, DayDraft[]>();
	for (const draft of draftDays(records).values()) {
		const start = serviceWeekStart(draft.date);
		const list = byWeek.get(start);
		if (list) list.push(draft);
		else byWeek.set(start, [draft]);
	}
	return [...byWeek.entries()]
		.sort((left, right) => left[0].localeCompare(right[0]))
		.map(([weekStart, drafts]) => settleWeek(weekStart, drafts, today, schedule));
}
