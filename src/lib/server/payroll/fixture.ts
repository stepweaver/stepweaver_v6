import { addCalendarDays } from '$lib/journal/mileage';
import { serviceWeekStart } from './clock';
import type { TimelineRecord } from './earnings';
import { CARRIER_PAY_RULES, type RateEntry } from './parameters';

/** Fixed clock for the fixture dashboard. 2026-11-28 is a Saturday. */
export const PAYROLL_FIXTURE_TODAY = '2026-11-28';

/**
 * Synthetic wages for the fixture only. Real rates stay in PAYROLL_RATE_TABLE.
 * The November rate is higher so a later week does not reuse the earlier rate.
 */
export const FIXTURE_PAY_RATES: readonly RateEntry[] = [
	{ effective: '2026-01-01', hourlyCents: 3_000, nightDifferentialCents: 123 },
	{ effective: '2026-11-01', hourlyCents: 3_150, nightDifferentialCents: 130 }
];

export const FIXTURE_PAY_SCHEDULE = {
	rules: CARRIER_PAY_RULES,
	rates: FIXTURE_PAY_RATES,
	origin: 'fixture'
} as const;

function shift(
	date: string,
	start: string,
	end: string,
	lunchMinutes: number | null = 30,
	lunchStart: string | null = '12:00'
): TimelineRecord {
	return { kind: 'shift', date, start, end, lunchMinutes, lunchStart };
}

export function fixturePayrollRecords(): TimelineRecord[] {
	const current = serviceWeekStart(PAYROLL_FIXTURE_TODAY);
	const records: TimelineRecord[] = [];

	for (let week = 12; week >= 2; week -= 1) {
		const saturday = addCalendarDays(current, -7 * week);
		if (week === 12) {
			records.push(shift(addCalendarDays(saturday, 2), '08:00', '16:30'));
			records.push({
				kind: 'shift',
				date: addCalendarDays(saturday, 3),
				start: '08:00',
				end: null,
				lunchMinutes: 30,
				lunchStart: '12:00'
			});
			continue;
		}
		if (week === 11) {
			for (let offset = 0; offset < 7; offset += 1) {
				records.push({ kind: 'non-working', date: addCalendarDays(saturday, offset) });
			}
			continue;
		}
		for (let offset = 2; offset <= 6; offset += 1) {
			records.push(shift(addCalendarDays(saturday, offset), '08:00', '16:30'));
		}
		if (week === 10) {
			records.push({ kind: 'paid-leave', date: saturday, paidUnits: 800 });
		}
	}

	const previous = addCalendarDays(current, -7);
	records.push(shift(addCalendarDays(previous, 1), '07:00', '15:00', 0, null));
	records.push(shift(addCalendarDays(previous, 2), '05:30', '14:00', 30, '11:00'));
	records.push(shift(addCalendarDays(previous, 3), '08:00', '16:30'));
	records.push(shift(addCalendarDays(previous, 4), '22:00', '06:30', 0, null));
	records.push(shift(addCalendarDays(previous, 5), '08:00', '16:30'));
	records.push(shift(addCalendarDays(previous, 6), '08:00', '19:00', 30, '12:00'));
	records.push({
		kind: 'shift',
		date: current,
		start: '08:00',
		end: '12:00',
		lunchMinutes: 0,
		lunchStart: null,
		pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
		privateNote: 'Fixture private note for steward review.'
	});
	return records;
}
