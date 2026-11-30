/**
 * Carrier calendar helpers. Pure date math — no Svelte, Notion, or Cloudflare.
 * Reuses the USPS service-week and pay-period anchors from payroll clock.
 */
import {
	addCalendarDays,
	calendarDate
} from '$lib/journal/mileage';
import {
	serviceWeekEnd,
	serviceWeekStart,
	uspsPayPeriod,
	weekday,
	type UspsPayPeriod
} from '$lib/server/payroll/clock';

export {
	addCalendarDays,
	calendarDate,
	serviceWeekEnd,
	serviceWeekStart,
	uspsPayPeriod,
	weekday,
	type UspsPayPeriod
};

/** USPS observed holidays (fixed + weekday-shifted where the Postal Service observes them). */
const FIXED_HOLIDAYS: readonly { month: number; day: number; name: string }[] = [
	{ month: 1, day: 1, name: "New Year's Day" },
	{ month: 6, day: 19, name: 'Juneteenth' },
	{ month: 7, day: 4, name: 'Independence Day' },
	{ month: 11, day: 11, name: 'Veterans Day' },
	{ month: 12, day: 25, name: 'Christmas Day' }
];

function nthWeekday(year: number, month: number, weekdayIndex: number, n: number): string {
	const first = new Date(Date.UTC(year, month - 1, 1));
	const firstWeekday = first.getUTCDay();
	const offset = (weekdayIndex - firstWeekday + 7) % 7;
	const day = 1 + offset + (n - 1) * 7;
	return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function lastWeekday(year: number, month: number, weekdayIndex: number): string {
	const last = new Date(Date.UTC(year, month, 0));
	const lastWeekday = last.getUTCDay();
	const offset = (lastWeekday - weekdayIndex + 7) % 7;
	const day = last.getUTCDate() - offset;
	return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Observed calendar date for a fixed holiday that falls on a weekend. */
function observedFixed(year: number, month: number, day: number): string {
	const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
	const dow = weekday(iso);
	if (dow === 0) return addCalendarDays(iso, 1);
	if (dow === 6) return addCalendarDays(iso, -1);
	return iso;
}

export type PostalHoliday = { date: string; name: string };

/** Postal holidays observed in a calendar year. */
export function postalHolidays(year: number): PostalHoliday[] {
	const holidays: PostalHoliday[] = [
		...FIXED_HOLIDAYS.map((holiday) => ({
			date: observedFixed(year, holiday.month, holiday.day),
			name: holiday.name
		})),
		{ date: nthWeekday(year, 1, 1, 3), name: 'Birthday of Martin Luther King, Jr.' },
		{ date: nthWeekday(year, 2, 1, 3), name: "Washington's Birthday" },
		{ date: lastWeekday(year, 5, 1), name: 'Memorial Day' },
		{ date: nthWeekday(year, 9, 1, 1), name: 'Labor Day' },
		{ date: nthWeekday(year, 10, 1, 2), name: 'Columbus Day' },
		{ date: nthWeekday(year, 11, 4, 4), name: 'Thanksgiving Day' }
	];
	return holidays.sort((left, right) => left.date.localeCompare(right.date));
}

export function isPostalHoliday(isoDate: string): PostalHoliday | null {
	const year = Number(isoDate.slice(0, 4));
	return postalHolidays(year).find((holiday) => holiday.date === isoDate) ?? null;
}

/**
 * Default payday: Friday that closes week 2 of the pay period.
 * Verified paydays may override this list when known from statements.
 */
export function defaultPaydayForWeekStart(weekStart: string): string | null {
	const period = uspsPayPeriod(weekStart);
	if (period.week !== 2) return null;
	return serviceWeekEnd(weekStart);
}

export function isPayday(
	isoDate: string,
	verifiedPaydays: readonly string[] = []
): boolean {
	if (verifiedPaydays.includes(isoDate)) return true;
	const weekStart = serviceWeekStart(isoDate);
	return defaultPaydayForWeekStart(weekStart) === isoDate;
}

export function monthGrid(year: number, month: number): string[] {
	const first = `${year}-${String(month).padStart(2, '0')}-01`;
	const start = serviceWeekStart(first);
	/** Six weeks covers every month when the grid opens on the prior Saturday. */
	const days: string[] = [];
	for (let offset = 0; offset < 42; offset += 1) {
		days.push(addCalendarDays(start, offset));
	}
	return days;
}

export function datesInRange(start: string, end: string): string[] {
	if (end < start) return [];
	const days: string[] = [];
	let cursor = start;
	while (cursor <= end) {
		days.push(cursor);
		cursor = addCalendarDays(cursor, 1);
	}
	return days;
}
