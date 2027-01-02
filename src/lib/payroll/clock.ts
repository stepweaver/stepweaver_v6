import { addCalendarDays, calendarDate } from '$lib/journal/mileage';

/** One clock unit is 0.01 hour, which is 36 seconds. */
export const UNITS_PER_DAY = 2400;

/**
 * USPS pay period 01 / 2026 opens Saturday 2025-12-13.
 * Nominal paydays recur every 14 days. A Friday January 1 payday is moved
 * to December 31, as in the USPS 2026 calendar.
 */
const USPS_PP1_START = '2025-12-13';

export type Range = {
	start: number;
	end: number;
};

export type UspsPayPeriod = {
	year: number;
	payPeriod: number;
	week: 1 | 2;
};

/** Historical Carrier's Log rows use Notice 30 HH:mm. */
const CLOCK_HHMM = /^(\d{1,2}):(\d{2})$/;
/** LiteBlue / Virtual Timecard rings are decimal hundredths: 10.02, 15.71. */
const CLOCK_DECIMAL = /^(\d{1,2})\.(\d{2})$/;

/** Notice 30: hundredths = round(minutes × 100 / 60). */
export function unitsFromMinutes(minutes: number): number {
	return Math.round((minutes * 100) / 60);
}

export function unitsFromClock(hour: number, minute: number): number {
	return hour * 100 + unitsFromMinutes(minute);
}

/** Wall-clock units in [0, 2400). 15.71 → 1571. */
export function unitsFromDecimal(hour: number, hundredths: number): number {
	return hour * 100 + hundredths;
}

/**
 * Convert a stored Lunch Minutes value into integer hundredths of an hour.
 *
 * - Whole minutes (0, 30, …) use Notice 30, matching the tour form.
 * - Non-integers are LiteBlue meal lengths in hours (0.01, 0.50) imported into
 *   the Lunch Minutes column. 0.01 hours → 1 unit.
 */
export function mealUnitsFromLunchMinutes(value: number): number | null {
	if (!Number.isFinite(value) || value < 0) return null;
	if (value === 0) return 0;
	if (Number.isInteger(value)) {
		if (value > 240) return null;
		return unitsFromMinutes(value);
	}
	const asHours = value * 100;
	const hourUnits = Math.round(asHours);
	if (value > 4 || Math.abs(asHours - hourUnits) > 1e-9) return null;
	return hourUnits;
}

/** Exact fractional minutes for an integer hundredth-hour meal (1 → 0.6). */
export function lunchMinutesFromMealUnits(units: number): number {
	return (units * 60) / 100;
}

/**
 * Parse a tour-form lunch length into a storable Lunch Minutes number.
 * Accepts whole minutes ("30"), fractional minutes that map to hundredths
 * ("0.6" → 0.01 hours stored), or LiteBlue hour fractions ("0.01", "0.50").
 */
export function parseLunchLengthInput(raw: string): number | null {
	const trimmed = raw.trim();
	if (!trimmed || !/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
	const value = Number(trimmed);
	if (!Number.isFinite(value) || value <= 0 || value > 240) return null;
	if (Number.isInteger(value)) return value;
	const asMinutes = (value * 100) / 60;
	const minuteUnits = Math.round(asMinutes);
	if (Math.abs(asMinutes - minuteUnits) < 1e-9 && minuteUnits >= 1) {
		return minuteUnits / 100;
	}
	const asHours = value * 100;
	const hourUnits = Math.round(asHours);
	if (value <= 4 && Math.abs(asHours - hourUnits) < 1e-9 && hourUnits >= 1) {
		return hourUnits / 100;
	}
	return null;
}

/**
 * Accepts USPS decimal rings (10.02) and legacy HH:mm rings (10:01).
 * Decimal rings are integer hundredths directly. HH:mm uses Notice 30.
 * Values such as 15.71 are never read as minutes past the hour.
 */
export function parseClock(value: string): number | null {
	const trimmed = value.trim();
	const decimal = CLOCK_DECIMAL.exec(trimmed);
	if (decimal) {
		const hour = Number(decimal[1]);
		const hundredths = Number(decimal[2]);
		if (hour > 23 || hundredths > 99) return null;
		return unitsFromDecimal(hour, hundredths);
	}
	const hhmm = CLOCK_HHMM.exec(trimmed);
	if (!hhmm) return null;
	const hour = Number(hhmm[1]);
	const minute = Number(hhmm[2]);
	if (hour > 23 || minute > 59) return null;
	return unitsFromClock(hour, minute);
}

/** Format wall-clock units as LiteBlue decimal rings with two fraction digits. */
export function formatClock(units: number): string {
	const normalized = ((units % UNITS_PER_DAY) + UNITS_PER_DAY) % UNITS_PER_DAY;
	const hours = Math.floor(normalized / 100);
	const hundredths = String(normalized % 100).padStart(2, '0');
	return `${hours}.${hundredths}`;
}

export function weekday(isoDate: string): number {
	const [year, month, day] = isoDate.split('-').map(Number);
	return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** Saturday that opens the USPS service week containing this calendar date. */
export function serviceWeekStart(isoDate: string): string {
	const day = weekday(isoDate);
	const back = day === 6 ? 0 : day + 1;
	return addCalendarDays(isoDate, -back);
}

/**
 * Pay period and week (1 or 2) for the USPS service week containing this date.
 * Anchored to the 2026 postal calendar used by LiteBlue and the imported statements.
 */
export function uspsPayPeriod(isoDate: string): UspsPayPeriod {
	const weekStart = serviceWeekStart(isoDate);
	const dayMs = 86_400_000;
	const delta = Math.round(
		(Date.parse(`${weekStart}T00:00:00Z`) - Date.parse(`${USPS_PP1_START}T00:00:00Z`)) / dayMs
	);
	const absolute = Math.floor(delta / 7);
	const periodOffset = Math.floor(absolute / 2);
	const payday = addCalendarDays(USPS_PP1_START, periodOffset * 14 + 20);
	const payYear = (date: string) =>
		Number((date.endsWith('-01-01') ? addCalendarDays(date, -1) : date).slice(0, 4));
	const year = payYear(payday);
	let payPeriod = 1;
	while (payYear(addCalendarDays(payday, -14 * payPeriod)) === year) payPeriod += 1;
	return { year, payPeriod, week: absolute % 2 === 0 ? 1 : 2 };
}

export function serviceWeekEnd(weekStart: string): string {
	return addCalendarDays(weekStart, 6);
}

export function covers(unit: number, ranges: readonly Range[]): boolean {
	return ranges.some((range) => unit >= range.start && unit < range.end);
}

export function nightRanges(spanEnd: number, nightStart: number, nightEnd: number): Range[] {
	const ranges: Range[] = [];
	const days = Math.max(1, Math.ceil(spanEnd / UNITS_PER_DAY));
	for (let day = 0; day < days; day += 1) {
		const origin = day * UNITS_PER_DAY;
		ranges.push({ start: origin, end: origin + nightEnd });
		ranges.push({ start: origin + nightStart, end: origin + UNITS_PER_DAY });
	}
	return ranges;
}

export function nightFringes(
	spanEnd: number,
	nightStart: number,
	nightEnd: number,
	leeway: number
): Range[] {
	const ranges: Range[] = [];
	const days = Math.max(1, Math.ceil(spanEnd / UNITS_PER_DAY));
	for (let day = 0; day < days; day += 1) {
		const origin = day * UNITS_PER_DAY;
		ranges.push({ start: origin + nightEnd - leeway, end: origin + nightEnd });
		ranges.push({ start: origin + nightStart, end: origin + nightStart + leeway });
	}
	return ranges;
}

/** December 25 only. A Friday or Monday observance is not Christmas-worked pay for a PTF. */
export function christmasRanges(serviceDate: string, spanEnd: number): Range[] {
	const ranges: Range[] = [];
	const days = Math.max(1, Math.ceil(spanEnd / UNITS_PER_DAY));
	for (let offset = 0; offset < days; offset += 1) {
		if (!addCalendarDays(serviceDate, offset).endsWith('-12-25')) continue;
		ranges.push({ start: offset * UNITS_PER_DAY, end: (offset + 1) * UNITS_PER_DAY });
	}
	return ranges;
}

export function sundayRanges(serviceDate: string, spanEnd: number): Range[] {
	const ranges: Range[] = [];
	const days = Math.max(1, Math.ceil(spanEnd / UNITS_PER_DAY));
	for (let offset = 0; offset < days; offset += 1) {
		if (weekday(addCalendarDays(serviceDate, offset)) !== 0) continue;
		ranges.push({ start: offset * UNITS_PER_DAY, end: (offset + 1) * UNITS_PER_DAY });
	}
	return ranges;
}

export function boundaryFringes(ranges: readonly Range[], leeway: number): Range[] {
	return ranges.flatMap((range) => [
		{ start: range.start, end: range.start + leeway },
		{ start: range.end - leeway, end: range.end }
	]);
}

export function calendarDayOrNull(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	return calendarDate(value.trim().slice(0, 10));
}

export function daysInclusive(start: string, end: string): number {
	const [startYear, startMonth, startDay] = start.split('-').map(Number);
	const [endYear, endMonth, endDay] = end.split('-').map(Number);
	const from = Date.UTC(startYear, startMonth - 1, startDay);
	const to = Date.UTC(endYear, endMonth - 1, endDay);
	return Math.round((to - from) / 86_400_000) + 1;
}
