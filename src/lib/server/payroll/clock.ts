import { addCalendarDays, calendarDate } from '$lib/journal/mileage';

/** One clock unit is 0.01 hour, which is 36 seconds. */
export const UNITS_PER_DAY = 2400;

export type Range = {
	start: number;
	end: number;
};

const CLOCK = /^(\d{1,2}):(\d{2})$/;

/** Notice 30: hundredths = round(minutes × 100 / 60). */
export function unitsFromMinutes(minutes: number): number {
	return Math.round((minutes * 100) / 60);
}

export function unitsFromClock(hour: number, minute: number): number {
	return hour * 100 + unitsFromMinutes(minute);
}

export function parseClock(value: string): number | null {
	const match = CLOCK.exec(value.trim());
	if (!match) return null;
	const hour = Number(match[1]);
	const minute = Number(match[2]);
	if (hour > 23 || minute > 59) return null;
	return unitsFromClock(hour, minute);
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
