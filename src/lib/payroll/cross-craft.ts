/**
 * Cross-craft rural assignment on a city-carrier tour.
 *
 * Article 7.2 of the NALC-USPS National Agreement does not authorize
 * cross-craft assignments between the city and rural crafts. Article 3.F
 * addresses emergency circumstances. A Branch 203 Springfield grievance
 * awarded a CCA 50 percent of base pay for time spent on rural carrier
 * duties. That award is a documented local outcome, not a nationwide
 * entitlement, and it does not by itself establish the same remedy for a PTF.
 *
 * The 0.50 multiplier is an explicit estimate. It is not applied to
 * overtime, penalty, Sunday premium, night differential, or holiday pay.
 * Rural hours stay inside paid work hours. The employee remains a city
 * carrier for contractual gross.
 *
 * Money uses the same half-up integer rounding as the payroll engine
 * (ELM 432.23). One clock unit is 0.01 hour.
 */

export const DEFAULT_REMEDY_MULTIPLIER_HUNDREDTHS = 50;
export const MAX_REMEDY_MULTIPLIER_HUNDREDTHS = 200;
export const CROSS_CRAFT_NOTE_MAX = 280;
export const CROSS_CRAFT_PERIOD_MAX = 32;

export const GRIEVANCE_STATUSES = ['unreviewed', 'pending', 'awarded', 'paid', 'denied'] as const;

export type GrievanceStatus = (typeof GRIEVANCE_STATUSES)[number];

export const GRIEVANCE_STATUS_LABEL: Record<GrievanceStatus, string> = {
	unreviewed: 'Unreviewed',
	pending: 'Pending',
	awarded: 'Awarded',
	paid: 'Paid',
	denied: 'Denied'
};

export type CrossCraftScope = 'full' | 'partial';

/**
 * Present only when the daily flag is on. A full shift stores no rural-hour
 * snapshot; those hours are the shift's paid work hours at calculation time.
 */
export type CrossCraftAssignment = {
	enabled: true;
	targetCraft: 'rural';
	scope: CrossCraftScope | 'invalid';
	/** Hundredths of an hour. Null for a full shift. */
	partialRuralUnits: number | null;
	notes: string | null;
	/** Null when a stored multiplier is outside 0.00–2.00. */
	remedyMultiplierHundredths: number | null;
	status: GrievanceStatus;
	awardedCents: number | null;
	paidCents: number | null;
	/** Calendar day the remedy was paid. Not the work date. */
	paymentDate: string | null;
	paymentPayPeriod: string | null;
};

export type CrossCraftFormInput = {
	enabled: boolean;
	scope: string;
	ruralHours: string;
	notes: string;
	multiplier: string;
	status: string;
	awarded: string;
	paid: string;
	paymentDate: string;
	paymentPayPeriod: string;
};

export type CrossCraftLine = {
	date: string;
	paidUnits: number;
	ruralUnits: number;
	cityUnits: number;
	baseHourlyCents: number | null;
	estimatedCents: number;
	status: GrievanceStatus;
	awardedCents: number | null;
	paidCents: number | null;
	paymentDate: string | null;
	paymentPayPeriod: string | null;
	notes: string | null;
	scope: CrossCraftScope | null;
	invalidReason: string | null;
};

export type CrossCraftSummary = {
	occurrences: number;
	ruralUnits: number;
	estimatedCents: number;
	/** Outstanding amount: estimate, or the award once one is recorded. Excludes paid and denied. */
	potentialCents: number;
	pendingCents: number;
	awardedCents: number;
	paidCents: number;
	lines: CrossCraftLine[];
};

export type CrossCraftShiftInput = {
	date: string;
	paidUnits: number | null;
	assignment: CrossCraftAssignment;
	baseHourlyCents: number | null;
};

const UNITS_PER_DAY = 2400;

function roundDiv(numerator: number, denominator: number): number {
	const negative = numerator < 0;
	const absolute = Math.abs(numerator);
	const quotient = Math.floor(absolute / denominator);
	const remainder = absolute % denominator;
	const rounded = remainder * 2 >= denominator ? quotient + 1 : quotient;
	return negative ? -rounded : rounded;
}

function hasControl(value: string): boolean {
	for (let index = 0; index < value.length; index += 1) {
		if (value.charCodeAt(index) < 32) return true;
	}
	return false;
}

function unitsFromMinutes(minutes: number): number {
	return Math.round((minutes * 100) / 60);
}

function parseRing(value: string): number | null {
	const trimmed = value.trim();
	const decimal = /^(\d{1,2})\.(\d{2})$/.exec(trimmed);
	if (decimal) {
		const hour = Number(decimal[1]);
		const hundredths = Number(decimal[2]);
		if (hour > 23 || hundredths > 99) return null;
		return hour * 100 + hundredths;
	}
	const hhmm = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
	if (!hhmm) return null;
	const hour = Number(hhmm[1]);
	const minute = Number(hhmm[2]);
	if (hour > 23 || minute > 59) return null;
	return hour * 100 + unitsFromMinutes(minute);
}

/** Meal length in hundredths, matching the tour form's lunch parser. */
function mealUnitsFromInput(raw: string): number | null {
	const trimmed = raw.trim();
	if (!trimmed || !/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
	const value = Number(trimmed);
	if (!Number.isFinite(value) || value <= 0 || value > 240) return null;
	if (Number.isInteger(value)) return unitsFromMinutes(value);
	const asMinutes = (value * 100) / 60;
	const minuteUnits = Math.round(asMinutes);
	if (Math.abs(asMinutes - minuteUnits) < 1e-9 && minuteUnits >= 1) return minuteUnits;
	const asHours = value * 100;
	const hourUnits = Math.round(asHours);
	if (value <= 4 && Math.abs(asHours - hourUnits) < 1e-9 && hourUnits >= 1) return hourUnits;
	return null;
}

/**
 * Paid work hundredths for a tour form. Unpaid lunch is removed.
 * Returns null when the rings cannot be measured; the server measurement
 * remains the source used for persistence.
 */
export function paidUnitsFromTour(
	begin: string,
	end: string,
	unpaidLunch: boolean,
	lunchRaw: string
): number | null {
	const start = parseRing(begin);
	const endClock = parseRing(end);
	if (start === null || endClock === null) return null;
	const finish = endClock <= start ? endClock + UNITS_PER_DAY : endClock;
	const duration = finish - start;
	if (!unpaidLunch) return duration;
	const meal = mealUnitsFromInput(lunchRaw);
	if (meal === null || meal > duration) return null;
	return duration - meal;
}

/** Postal duration such as 2, 2.5, or 2.50. Negative text does not parse. */
export function parsePostalDuration(raw: string): number | null {
	const trimmed = raw.trim();
	if (!/^\d{1,2}(\.\d{1,2})?$/.test(trimmed)) return null;
	const value = Number(trimmed);
	if (!Number.isFinite(value) || value < 0) return null;
	const units = Math.round(value * 100);
	if (Math.abs(value * 100 - units) > 1e-6 || units > UNITS_PER_DAY) return null;
	return units;
}

export function formatPostalHours(units: number): string {
	const negative = units < 0;
	const absolute = Math.abs(units);
	const hours = Math.floor(absolute / 100);
	const hundredths = String(absolute % 100).padStart(2, '0');
	return `${negative ? '-' : ''}${hours}.${hundredths}`;
}

export function hourNumberFromUnits(units: number): number {
	return units / 100;
}

/**
 * Hundredths of a decimal Notion number. Negatives are preserved so a bad
 * stored value can be rejected instead of clamped to zero.
 */
export function hundredthsFromDecimal(value: number): number | null {
	if (!Number.isFinite(value)) return null;
	const negative = value < 0;
	const absolute = Math.abs(value);
	const [whole, frac = ''] = absolute.toFixed(6).split('.');
	const micros = Number(whole) * 1_000_000 + Number((frac + '000000').slice(0, 6));
	if (!Number.isSafeInteger(micros)) return null;
	const hundredths = roundDiv(micros, 10_000);
	return negative ? -hundredths : hundredths;
}

function calendarDay(value: string): string | null {
	const day = value.trim();
	if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
	const [year, month, date] = day.split('-').map(Number);
	if (!year || !month || !date) return null;
	if (year < 2020 || year > 2100) return null;
	const parsed = new Date(Date.UTC(year, month - 1, date));
	if (
		parsed.getUTCFullYear() !== year ||
		parsed.getUTCMonth() !== month - 1 ||
		parsed.getUTCDate() !== date
	) {
		return null;
	}
	return day;
}

function parseMultiplierHundredths(raw: string): number | null | 'invalid' {
	const trimmed = raw.trim();
	if (!trimmed) return DEFAULT_REMEDY_MULTIPLIER_HUNDREDTHS;
	if (!/^\d{1,2}(\.\d{1,2})?$/.test(trimmed)) return 'invalid';
	const value = Number(trimmed);
	const hundredths = Math.round(value * 100);
	if (Math.abs(value * 100 - hundredths) > 1e-6) return 'invalid';
	if (hundredths < 0 || hundredths > MAX_REMEDY_MULTIPLIER_HUNDREDTHS) return 'invalid';
	return hundredths;
}

function parseMoney(
	raw: string,
	label: string
): { ok: true; cents: number | null } | { ok: false; error: string } {
	const trimmed = raw.trim();
	if (!trimmed) return { ok: true, cents: null };
	if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
		return {
			ok: false,
			error: `${label} needs dollars and cents, or it can be left blank.`
		};
	}
	const value = Number(trimmed);
	const cents = Math.round(value * 100);
	if (
		!Number.isFinite(value) ||
		Math.abs(value * 100 - cents) > 1e-6 ||
		cents < 0 ||
		cents > 10_000_000
	) {
		return {
			ok: false,
			error: `${label} needs dollars and cents, or it can be left blank.`
		};
	}
	return { ok: true, cents };
}

export function moneyInputFromCents(cents: number | null): string {
	if (cents === null) return '';
	const negative = cents < 0;
	const absolute = Math.abs(cents);
	const dollars = Math.floor(absolute / 100);
	const remainder = String(absolute % 100).padStart(2, '0');
	return `${negative ? '-' : ''}${dollars}.${remainder}`;
}

export function multiplierInput(hundredths: number | null): string {
	if (hundredths === null) return '';
	const dollars = Math.floor(hundredths / 100);
	const remainder = String(hundredths % 100).padStart(2, '0');
	return `${dollars}.${remainder}`;
}

/**
 * ruralHours × base hourly rate × multiplier.
 * Multiplier hundredths of 50 are one half. Overtime rates are not an input.
 */
export function remedyCents(
	ruralUnits: number,
	baseHourlyCents: number,
	multiplierHundredths: number
): number {
	if (ruralUnits <= 0 || baseHourlyCents <= 0 || multiplierHundredths <= 0) return 0;
	if (
		!Number.isInteger(ruralUnits) ||
		!Number.isInteger(baseHourlyCents) ||
		!Number.isInteger(multiplierHundredths)
	) {
		throw new Error('Cross-craft remedy needs integer units, cents, and multiplier hundredths');
	}
	return roundDiv(ruralUnits * baseHourlyCents * multiplierHundredths, 10_000);
}

export function applicableRemedyCents(input: {
	status: GrievanceStatus;
	estimatedCents: number;
	awardedCents: number | null;
}): number {
	if (input.status === 'denied' || input.status === 'paid') return 0;
	if (input.awardedCents !== null && input.awardedCents >= 0) return input.awardedCents;
	return input.estimatedCents;
}

function resolveRuralUnits(
	assignment: CrossCraftAssignment,
	paidUnits: number | null
): { ok: true; units: number } | { ok: false; reason: string } {
	if (assignment.scope === 'invalid' || assignment.targetCraft !== 'rural') {
		return { ok: false, reason: 'That cross-craft assignment could not be read.' };
	}
	if (assignment.remedyMultiplierHundredths === null) {
		return { ok: false, reason: 'The remedy multiplier needs a value from 0.00 to 2.00.' };
	}
	if (
		(assignment.awardedCents !== null && assignment.awardedCents < 0) ||
		(assignment.paidCents !== null && assignment.paidCents < 0)
	) {
		return { ok: false, reason: 'Compensation amounts cannot be negative.' };
	}
	if (assignment.scope === 'full') {
		if (paidUnits === null) {
			return {
				ok: false,
				reason: 'Paid work hours are not known, so rural hours were not estimated.'
			};
		}
		if (paidUnits < 0) return { ok: false, reason: 'Rural hours cannot be negative.' };
		return { ok: true, units: paidUnits };
	}
	const partial = assignment.partialRuralUnits;
	if (partial === null) return { ok: false, reason: 'Enter rural hours for a partial shift.' };
	if (partial < 0) return { ok: false, reason: 'Rural hours cannot be negative.' };
	if (partial === 0) return { ok: false, reason: 'Enter rural hours for a partial shift.' };
	if (paidUnits === null) {
		return {
			ok: false,
			reason: 'Paid work hours are not known, so rural hours were not estimated.'
		};
	}
	if (partial > paidUnits) {
		return { ok: false, reason: 'Rural hours cannot exceed paid work hours.' };
	}
	return { ok: true, units: partial };
}

export function validateCrossCraftEntry(
	input: CrossCraftFormInput,
	paidUnits: number | null
): { ok: true; assignment: CrossCraftAssignment | null } | { ok: false; error: string } {
	if (!input.enabled) return { ok: true, assignment: null };
	const scope = input.scope.trim();
	if (scope !== 'full' && scope !== 'partial') {
		return { ok: false, error: 'Choose entire shift or part of the shift.' };
	}
	let partialRuralUnits: number | null = null;
	if (scope === 'partial') {
		const units = parsePostalDuration(input.ruralHours);
		if (units === null) {
			if (input.ruralHours.trim().startsWith('-')) {
				return { ok: false, error: 'Rural hours cannot be negative.' };
			}
			return {
				ok: false,
				error: 'Rural hours need a postal length such as 2.00 or 2.5.'
			};
		}
		if (units <= 0) return { ok: false, error: 'Enter rural hours for a partial shift.' };
		partialRuralUnits = units;
	}
	const notes = input.notes.trim();
	if (notes.length > CROSS_CRAFT_NOTE_MAX || hasControl(notes)) {
		return {
			ok: false,
			error: `Cross-craft notes are limited to ${CROSS_CRAFT_NOTE_MAX} characters and cannot include control characters.`
		};
	}
	const multiplier = parseMultiplierHundredths(input.multiplier);
	if (multiplier === 'invalid') {
		return {
			ok: false,
			error: 'The remedy multiplier needs a value from 0.00 to 2.00. Leave it blank to use 0.50.'
		};
	}
	const status = input.status.trim() || 'unreviewed';
	if (!GRIEVANCE_STATUSES.includes(status as GrievanceStatus)) {
		return { ok: false, error: 'Grievance status was not recognized.' };
	}
	const awarded = parseMoney(input.awarded, 'Awarded compensation');
	if (!awarded.ok) return awarded;
	const paid = parseMoney(input.paid, 'Paid compensation');
	if (!paid.ok) return paid;
	const paymentRaw = input.paymentDate.trim();
	const paymentDate = paymentRaw ? calendarDay(paymentRaw) : null;
	if (paymentRaw && !paymentDate) {
		return {
			ok: false,
			error: 'Payment date needs a real calendar day, or it can be left blank.'
		};
	}
	const period = input.paymentPayPeriod.trim();
	if (
		period.length > CROSS_CRAFT_PERIOD_MAX ||
		hasControl(period) ||
		(period !== '' && !/^[A-Za-z0-9][A-Za-z0-9 ./-]*$/.test(period))
	) {
		return {
			ok: false,
			error: 'Payment period needs a short pay-period reference, not a name or address.'
		};
	}
	const assignment: CrossCraftAssignment = {
		enabled: true,
		targetCraft: 'rural',
		scope,
		partialRuralUnits,
		notes: notes || null,
		remedyMultiplierHundredths: multiplier,
		status: status as GrievanceStatus,
		awardedCents: awarded.cents,
		paidCents: paid.cents,
		paymentDate,
		paymentPayPeriod: period || null
	};
	if (paidUnits !== null) {
		const resolved = resolveRuralUnits(assignment, paidUnits);
		if (!resolved.ok) return { ok: false, error: resolved.reason };
	}
	return { ok: true, assignment };
}

export function assignmentFromStored(input: {
	target: string | null;
	scope: string | null;
	ruralHours: number | null;
	notes: string | null;
	multiplier: number | null;
	status: string | null;
	awarded: number | null;
	paid: number | null;
	paymentDate: string | null;
	paymentPayPeriod: string | null;
}): CrossCraftAssignment {
	const scope = input.scope === 'full' || input.scope === 'partial' ? input.scope : 'invalid';
	const partial =
		scope === 'partial' && input.ruralHours !== null
			? hundredthsFromDecimal(input.ruralHours)
			: null;
	let multiplier: number | null = DEFAULT_REMEDY_MULTIPLIER_HUNDREDTHS;
	if (input.multiplier !== null) {
		const hundredths = hundredthsFromDecimal(input.multiplier);
		multiplier =
			hundredths !== null && hundredths >= 0 && hundredths <= MAX_REMEDY_MULTIPLIER_HUNDREDTHS
				? hundredths
				: null;
	}
	const status = GRIEVANCE_STATUSES.includes(input.status as GrievanceStatus)
		? (input.status as GrievanceStatus)
		: 'unreviewed';
	const awarded = input.awarded === null ? null : hundredthsFromDecimal(input.awarded);
	const paid = input.paid === null ? null : hundredthsFromDecimal(input.paid);
	return {
		enabled: true,
		targetCraft: 'rural',
		scope: input.target !== null && input.target !== 'rural' ? 'invalid' : scope,
		partialRuralUnits: partial,
		notes: input.notes,
		remedyMultiplierHundredths: multiplier,
		status,
		awardedCents: awarded,
		paidCents: paid,
		paymentDate: input.paymentDate,
		paymentPayPeriod: input.paymentPayPeriod
	};
}

export function summarizeShiftCrossCraft(
	shifts: readonly CrossCraftShiftInput[]
): CrossCraftSummary | null {
	if (shifts.length === 0) return null;
	const lines: CrossCraftLine[] = [];
	let ruralUnits = 0;
	let estimatedCents = 0;
	let potentialCents = 0;
	let pendingCents = 0;
	let awardedCents = 0;
	let paidCents = 0;
	for (const shift of shifts) {
		const resolved = resolveRuralUnits(shift.assignment, shift.paidUnits);
		const paid = shift.paidUnits ?? 0;
		const base = shift.baseHourlyCents;
		if (!resolved.ok) {
			lines.push({
				date: shift.date,
				paidUnits: paid,
				ruralUnits: 0,
				cityUnits: paid,
				baseHourlyCents: base,
				estimatedCents: 0,
				status: shift.assignment.status,
				awardedCents: shift.assignment.awardedCents,
				paidCents: shift.assignment.paidCents,
				paymentDate: shift.assignment.paymentDate,
				paymentPayPeriod: shift.assignment.paymentPayPeriod,
				notes: shift.assignment.notes,
				scope: shift.assignment.scope === 'invalid' ? null : shift.assignment.scope,
				invalidReason: resolved.reason
			});
			continue;
		}
		const units = resolved.units;
		const multiplier = shift.assignment.remedyMultiplierHundredths ?? 0;
		const estimated = base === null ? 0 : remedyCents(units, base, multiplier);
		const applicable = applicableRemedyCents({
			status: shift.assignment.status,
			estimatedCents: estimated,
			awardedCents: shift.assignment.awardedCents
		});
		const rateMissing = base === null && units > 0 && shift.assignment.awardedCents === null;
		ruralUnits += units;
		estimatedCents += estimated;
		potentialCents += applicable;
		if (shift.assignment.status === 'pending' || shift.assignment.status === 'unreviewed') {
			pendingCents += applicable;
		}
		if (
			shift.assignment.status === 'awarded' &&
			shift.assignment.awardedCents !== null &&
			shift.assignment.awardedCents >= 0
		) {
			awardedCents += shift.assignment.awardedCents;
		}
		if (shift.assignment.status === 'paid') {
			const paidAmount = shift.assignment.paidCents ?? shift.assignment.awardedCents ?? 0;
			if (paidAmount > 0) paidCents += paidAmount;
		}
		lines.push({
			date: shift.date,
			paidUnits: paid,
			ruralUnits: units,
			cityUnits: paid - units,
			baseHourlyCents: base,
			estimatedCents: estimated,
			status: shift.assignment.status,
			awardedCents: shift.assignment.awardedCents,
			paidCents: shift.assignment.paidCents,
			paymentDate: shift.assignment.paymentDate,
			paymentPayPeriod: shift.assignment.paymentPayPeriod,
			notes: shift.assignment.notes,
			scope: shift.assignment.scope === 'full' ? 'full' : 'partial',
			invalidReason: rateMissing ? 'No base hourly rate covers this work date.' : null
		});
	}
	return {
		occurrences: lines.length,
		ruralUnits,
		estimatedCents,
		potentialCents,
		pendingCents,
		awardedCents,
		paidCents,
		lines
	};
}

export function mergeCrossCraftSummaries(
	parts: readonly CrossCraftSummary[]
): CrossCraftSummary | null {
	if (parts.length === 0) return null;
	return {
		occurrences: parts.reduce((sum, part) => sum + part.occurrences, 0),
		ruralUnits: parts.reduce((sum, part) => sum + part.ruralUnits, 0),
		estimatedCents: parts.reduce((sum, part) => sum + part.estimatedCents, 0),
		potentialCents: parts.reduce((sum, part) => sum + part.potentialCents, 0),
		pendingCents: parts.reduce((sum, part) => sum + part.pendingCents, 0),
		awardedCents: parts.reduce((sum, part) => sum + part.awardedCents, 0),
		paidCents: parts.reduce((sum, part) => sum + part.paidCents, 0),
		lines: parts.flatMap((part) => part.lines)
	};
}
