import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { JOURNAL_PROPERTY_NAMES } from '$lib/server/journal/normalize';
import type { NotionFetcher } from '$lib/server/writing/notion';
import {
	formatClock,
	mealUnitsFromLunchMinutes,
	parseClock,
	parseLunchLengthInput,
	unitsFromMinutes,
	uspsPayPeriod
} from './clock';
import { appendTourEntry, parseTourEntryForm, tourEntryCreateBody } from './entry-write';
import { fixturePayrollRecords, PAYROLL_FIXTURE_TODAY } from './fixture';
import { loadPayroll, PAYROLL_HISTORY_KV_KEY } from './load';
import { amazonDeliveryForNewEntry } from './amazon';
import { PAYROLL_PROPERTY_NAMES, parsePayrollPages } from './notion';
import { CARRIER_PAY_RULES, parseRateTable, premiumCents, roundDiv } from './parameters';
import { parseOfficialPayroll, summarizeOfficial } from './history';
import { dollarsToCents, parsePayRatePages } from './rates';
import { settleTimeline, type TimelineRecord } from './earnings';
import { formatCents, formatUnits, presentProjection } from './present';
import { projectEarnings } from './project';
import { measureShift } from './shift';

const RATES = [
	{ effective: '2026-01-01', hourlyCents: 3_000, nightDifferentialCents: 100 },
	{ effective: '2026-11-01', hourlyCents: 3_150, nightDifferentialCents: 130 }
];
const SCHEDULE = { rules: CARRIER_PAY_RULES, rates: RATES };

function worked(
	date: string,
	start: string | null,
	end: string | null,
	lunchMinutes: number | null = 0,
	lunchStart: string | null = null
): Extract<TimelineRecord, { kind: 'shift' }> {
	return { kind: 'shift', date, start, end, lunchMinutes, lunchStart };
}

describe('clock rings', () => {
	it('converts minutes to USPS hundredths', () => {
		expect(unitsFromMinutes(1)).toBe(2);
		expect(unitsFromMinutes(5)).toBe(8);
		expect(unitsFromMinutes(15)).toBe(25);
		expect(unitsFromMinutes(30)).toBe(50);
		expect(unitsFromMinutes(50)).toBe(83);
		expect(unitsFromMinutes(59)).toBe(98);
	});

	it('rounds a half cent up', () => {
		expect(roundDiv(1, 2)).toBe(1);
		expect(roundDiv(1, 3)).toBe(0);
		expect(roundDiv(2, 3)).toBe(1);
	});
});

describe('USPS decimal clock rings', () => {
	it('reads decimal rings as hundredths, not minutes', () => {
		expect(parseClock('10.02')).toBe(1002);
		expect(parseClock('15.71')).toBe(1571);
		expect(parseClock('0.00')).toBe(0);
		expect(parseClock('15.71')).not.toBe(15 * 100 + unitsFromMinutes(71));
	});

	it('still reads legacy HH:mm rings through Notice 30', () => {
		expect(parseClock('10:01')).toBe(1002);
		expect(parseClock('08:00')).toBe(800);
		expect(parseClock('16:30')).toBe(1650);
	});

	it('rejects malformed rings', () => {
		for (const bad of ['', '25.00', '10.5', '10.123', '10:60', '24:00', 'abc', '10.', '-1.00']) {
			expect(parseClock(bad), bad).toBeNull();
		}
	});

	it('formats wall-clock units as decimal rings', () => {
		expect(formatClock(1002)).toBe('10.02');
		expect(formatClock(1571)).toBe('15.71');
		expect(formatClock(800)).toBe('8.00');
		expect(formatClock(2400)).toBe('0.00');
	});

	it('numbers USPS pay periods from the 2026 postal calendar', () => {
		expect(uspsPayPeriod('2026-11-29')).toEqual({ year: 2026, payPeriod: 26, week: 1 });
		expect(uspsPayPeriod('2026-11-28')).toEqual({ year: 2026, payPeriod: 26, week: 1 });
		expect(uspsPayPeriod('2026-12-05')).toEqual({ year: 2026, payPeriod: 26, week: 2 });
		expect(uspsPayPeriod('2025-12-13')).toEqual({ year: 2026, payPeriod: 1, week: 1 });
	});

	it('measures a decimal tour and keeps Sunday premium on the calendar', () => {
		const rule = CARRIER_PAY_RULES[1];
		const sunday = measureShift(
			{ date: '2026-11-29', start: '10.02', end: '15.71', lunchMinutes: 0, lunchStart: null },
			rule
		);
		expect(sunday.status).toBe('complete');
		expect(sunday.paidUnits).toBe(569);
		expect(sunday.sundayUnits).toBe(569);
		expect(formatUnits(sunday.paidUnits ?? 0)).toBe('5.69');
	});

	it('deducts an unpaid lunch from a decimal tour', () => {
		const rule = CARRIER_PAY_RULES[1];
		const measured = measureShift(
			{ date: '2026-10-07', start: '10.02', end: '15.71', lunchMinutes: 30, lunchStart: null },
			rule
		);
		expect(measured.paidUnits).toBe(569 - 50);
		const none = measureShift(
			{ date: '2026-10-07', start: '10.02', end: '15.71', lunchMinutes: 0, lunchStart: null },
			rule
		);
		expect(none.paidUnits).toBe(569);
	});

	it('crosses midnight with decimal rings', () => {
		const measured = measureShift(
			{ date: '2026-10-07', start: '22.00', end: '6.50', lunchMinutes: 0, lunchStart: null },
			CARRIER_PAY_RULES[1]
		);
		expect(measured.status).toBe('complete');
		expect(measured.paidUnits).toBe(850);
		expect(measured.nightUnits).toBe(800);
	});
});

describe('hundredth-hour unpaid meals', () => {
	const rule = CARRIER_PAY_RULES[1];

	it('maps LiteBlue hour fractions and fractional minutes to meal units', () => {
		expect(mealUnitsFromLunchMinutes(0.01)).toBe(1);
		expect(mealUnitsFromLunchMinutes(0.5)).toBe(50);
		expect(mealUnitsFromLunchMinutes(30)).toBe(50);
		expect(mealUnitsFromLunchMinutes(0)).toBe(0);
		expect(parseLunchLengthInput('0.6')).toBe(0.01);
		expect(parseLunchLengthInput('0.01')).toBe(0.01);
		expect(parseLunchLengthInput('30')).toBe(30);
	});

	it('measures BT 09.83 ET 19.81 meal 0.01h as 9.97 working hours', () => {
		const measured = measureShift(
			{ date: '2026-03-10', start: '09.83', end: '19.81', lunchMinutes: 0.01, lunchStart: null },
			rule
		);
		// Paid length is known; night placement may stay unknown without OL/IL.
		expect(measured.paidUnits).toBe(997);
		expect(formatUnits(measured.paidUnits ?? 0)).toBe('9.97');
		const pinned = measureShift(
			{
				date: '2026-03-10',
				start: '09.83',
				end: '19.81',
				lunchMinutes: 0.01,
				lunchStart: '12.00'
			},
			rule
		);
		expect(pinned.status).toBe('complete');
		expect(pinned.paidUnits).toBe(997);
	});

	it('measures BT 08.01 ET 16.89 meal 0.01h as 8.87 working hours', () => {
		const measured = measureShift(
			{ date: '2026-03-11', start: '08.01', end: '16.89', lunchMinutes: 0.01, lunchStart: null },
			rule
		);
		expect(measured.status).toBe('complete');
		expect(measured.paidUnits).toBe(887);
		expect(formatUnits(measured.paidUnits ?? 0)).toBe('8.87');
	});

	it('measures BT 10.03 ET 16.18 with no unpaid meal as 6.15 working hours', () => {
		const measured = measureShift(
			{ date: '2026-03-12', start: '10.03', end: '16.18', lunchMinutes: 0, lunchStart: null },
			rule
		);
		expect(measured.status).toBe('complete');
		expect(measured.paidUnits).toBe(615);
		expect(formatUnits(measured.paidUnits ?? 0)).toBe('6.15');
	});

	it('measures BT 10.02 ET 15.71 with no unpaid meal as 5.69 working hours', () => {
		const measured = measureShift(
			{ date: '2026-03-13', start: '10.02', end: '15.71', lunchMinutes: 0, lunchStart: null },
			rule
		);
		expect(measured.status).toBe('complete');
		expect(measured.paidUnits).toBe(569);
		expect(formatUnits(measured.paidUnits ?? 0)).toBe('5.69');
	});

	it('accepts OL and IL decimal rings for meal placement', () => {
		const measured = measureShift(
			{
				date: '2026-03-10',
				start: '09.83',
				end: '19.81',
				lunchMinutes: 0.01,
				lunchStart: null,
				outLunch: '12.00',
				inLunch: '12.01'
			},
			rule
		);
		expect(measured.status).toBe('complete');
		expect(measured.paidUnits).toBe(997);
	});

	it('never invents a 30-minute lunch when unpaid meal is zero', () => {
		const measured = measureShift(
			{ date: '2026-03-12', start: '10.03', end: '16.18', lunchMinutes: 0, lunchStart: null },
			rule
		);
		expect(measured.paidUnits).toBe(615);
	});

	it('keeps legacy HH:mm tours with whole-minute lunches', () => {
		const measured = measureShift(
			{ date: '2026-10-07', start: '08:00', end: '16:30', lunchMinutes: 30, lunchStart: null },
			rule
		);
		expect(measured.status).toBe('complete');
		expect(measured.paidUnits).toBe(800);
	});
});

describe('tour entry form', () => {
	const base = {
		date: '2026-11-29',
		beginTour: '10.02',
		endTour: '15.71',
		unpaidLunch: 'no',
		lunchMinutes: '',
		lunchStart: '',
		amazon: undefined as string | undefined,
		miles: '',
		weightLbs: '',
		publishPublic: undefined as string | undefined
	};

	it('stores decimal rings and a zero lunch when there is no unpaid lunch', () => {
		const parsed = parseTourEntryForm(base);
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.draft).toMatchObject({
			date: '2026-11-29',
			beginTour: '10.02',
			endTour: '15.71',
			lunchMinutes: 0,
			lunchStart: null,
			amazon: false,
			miles: null,
			weightLbs: null,
			publishPublic: false
		});
	});

	it('saves a full paid leave day without clock rings, mileage or an Amazon assignment', async () => {
		const fields = { ...base, beginTour: '', endTour: '', paidLeaveHours: '8', amazon: 'on' };
		const calls: unknown[] = [];
		const fetcher: NotionFetcher = async (_url, init) => {
			if (init?.method === 'POST') {
				calls.push(JSON.parse(String(init.body)));
				return new Response('{}', { status: 200 });
			}
			return new Response(JSON.stringify({ data_sources: [{ id: 'source' }] }));
		};
		const result = await appendTourEntry({ fetcher, apiKey: 'test', databaseId: 'db', fields });
		expect(result).toEqual({ ok: true });
		expect(calls).toHaveLength(1);
		expect(calls[0]).toMatchObject({
			properties: {
				'Paid Leave Hours': { number: 8 },
				'Start Time': { rich_text: [] },
				'End Time': { rich_text: [] },
				'Amazon Delivery': { checkbox: false },
				'Publish Public': { checkbox: false }
			}
		});
		expect(calls[0]).not.toHaveProperty('properties.Miles Walked');
		expect(calls[0]).not.toHaveProperty('properties.Work Performed');
	});

	it('writes partial leave alongside actual work without changing the clock rings', () => {
		const parsed = parseTourEntryForm({ ...base, paidLeaveHours: '2.25', miles: '5' });
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		const body = tourEntryCreateBody({ databaseId: 'db', dataSourceId: 'source' }, parsed.draft);
		expect(body.properties).toMatchObject({
			'Paid Leave Hours': { number: 2.25 },
			'Start Time': { rich_text: [{ text: { content: '10.02' } }] },
			'End Time': { rich_text: [{ text: { content: '15.71' } }] },
			'Miles Walked': { number: 5 }
		});
		const normal = parseTourEntryForm(base);
		if (normal.ok) {
			expect(
				tourEntryCreateBody({ databaseId: 'db', dataSourceId: '' }, normal.draft).properties
			).not.toHaveProperty('Paid Leave Hours');
		}
	});

	it('rejects invalid leave, a single ring, and work mileage on a leave-only day', () => {
		for (const paidLeaveHours of ['-1', '25', '1.001', 'NaN', '1e1']) {
			expect(parseTourEntryForm({ ...base, paidLeaveHours }).ok).toBe(false);
		}
		expect(parseTourEntryForm({ ...base, endTour: '', paidLeaveHours: '8' }).ok).toBe(false);
		expect(
			parseTourEntryForm({ ...base, beginTour: '', endTour: '', paidLeaveHours: '8', miles: '1' })
				.ok
		).toBe(false);
	});

	it('accepts an optional private note in the same tour entry', () => {
		const parsed = parseTourEntryForm({ ...base, privateNote: 'Recorded at end of tour.' });
		expect(parsed.ok).toBe(true);
		if (parsed.ok) expect(parsed.draft.privateNote).toBe('Recorded at end of tour.');
		expect(parseTourEntryForm({ ...base, privateNote: 'x'.repeat(2001) }).ok).toBe(false);
	});

	it('normalizes HH:mm input to a decimal ring', () => {
		const parsed = parseTourEntryForm({ ...base, beginTour: '10:01', endTour: '16:30' });
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.draft.beginTour).toBe('10.02');
		expect(parsed.draft.endTour).toBe('16.50');
	});

	it('keeps lunch minutes only when an unpaid lunch is chosen', () => {
		const lunch = parseTourEntryForm({
			...base,
			date: '2026-10-07',
			unpaidLunch: 'yes',
			lunchMinutes: '30',
			amazon: 'on',
			miles: '3.5',
			publishPublic: 'yes'
		});
		expect(lunch.ok).toBe(true);
		if (!lunch.ok) return;
		expect(lunch.draft).toMatchObject({
			lunchMinutes: 30,
			amazon: true,
			miles: 3.5,
			publishPublic: true
		});
		expect(parseTourEntryForm({ ...base, unpaidLunch: 'yes', lunchMinutes: '' }).ok).toBe(false);
	});

	it('automatically includes journal measurements while keeping blank entries unmarked', () => {
		const withMiles = parseTourEntryForm({ ...base, miles: '3.5' });
		expect(withMiles.ok).toBe(true);
		if (withMiles.ok) expect(withMiles.draft.publishPublic).toBe(true);
		const withWeight = parseTourEntryForm({ ...base, weightLbs: '200.5' });
		expect(withWeight.ok).toBe(true);
		if (withWeight.ok) {
			expect(withWeight.draft.weightLbs).toBe(200.5);
			expect(withWeight.draft.publishPublic).toBe(true);
		}
		const optedIn = parseTourEntryForm({
			...base,
			miles: '3.5',
			weightLbs: '200',
			publishPublic: 'yes'
		});
		expect(optedIn.ok).toBe(true);
		if (optedIn.ok) expect(optedIn.draft.publishPublic).toBe(true);
		const optedOut = parseTourEntryForm({
			...base,
			miles: '3.5',
			weightLbs: '200',
			publishPublic: 'no'
		});
		expect(optedOut.ok).toBe(true);
		if (optedOut.ok) expect(optedOut.draft.publishPublic).toBe(true);
		const blank = parseTourEntryForm({ ...base, miles: '', weightLbs: '' });
		expect(blank.ok).toBe(true);
		if (blank.ok) {
			expect(blank.draft.miles).toBeNull();
			expect(blank.draft.weightLbs).toBeNull();
			expect(blank.draft.publishPublic).toBe(false);
		}
		expect(parseTourEntryForm({ ...base, weightLbs: '0' }).ok).toBe(false);
	});

	it('accepts a LiteBlue 0.01-hour meal and fractional 0.6 minutes', () => {
		const hours = parseTourEntryForm({
			...base,
			date: '2026-03-10',
			beginTour: '09.83',
			endTour: '19.81',
			unpaidLunch: 'yes',
			lunchMinutes: '0.01'
		});
		expect(hours.ok).toBe(true);
		if (!hours.ok) return;
		expect(hours.draft.lunchMinutes).toBe(0.01);
		const fractional = parseTourEntryForm({
			...base,
			date: '2026-03-10',
			beginTour: '09.83',
			endTour: '19.81',
			unpaidLunch: 'yes',
			lunchMinutes: '0.6'
		});
		expect(fractional.ok).toBe(true);
		if (!fractional.ok) return;
		expect(fractional.draft.lunchMinutes).toBe(0.01);
	});

	it('rejects a bad date or ring', () => {
		expect(parseTourEntryForm({ ...base, date: '2026-02-31' }).ok).toBe(false);
		expect(parseTourEntryForm({ ...base, beginTour: '25.00' }).ok).toBe(false);
		expect(parseTourEntryForm({ ...base, endTour: '' }).ok).toBe(false);
	});
});

describe('virtual timecard presentation', () => {
	it('shows decimal BT and ET and the USPS pay period and week', () => {
		const projection = projectEarnings(
			[worked('2026-11-29', '10.02', '15.71'), worked('2026-11-30', '10:01', '16:30')],
			'2026-12-05',
			SCHEDULE
		);
		const presented = presentProjection(projection, '2026-11-29', [
			worked('2026-11-29', '10.02', '15.71'),
			worked('2026-11-30', '10:01', '16:30')
		]);
		const dashboard = presented.weeklyDashboard;
		expect(dashboard.serviceWeekStart).toBe('2026-11-28');
		expect(dashboard.payPeriodNumber).toBe(26);
		expect(dashboard.payPeriodWeek).toBe(1);
		const sunday = dashboard.days.find((day) => day.date === '2026-11-29');
		expect(sunday?.start).toBe('10.02');
		expect(sunday?.end).toBe('15.71');
		expect(sunday?.workedHours).toBe('5.69');
		const monday = dashboard.days.find((day) => day.date === '2026-11-30');
		expect(monday?.start).toBe('10.02');
		expect(monday?.end).toBe('16.50');
	});

	it('numbers the second service week of a pay period as week 2', () => {
		const projection = projectEarnings(
			[worked('2026-12-06', '10.02', '15.71')],
			'2026-12-12',
			SCHEDULE
		);
		const presented = presentProjection(projection, '2026-12-06');
		expect(presented.weeklyDashboard.payPeriodNumber).toBe(26);
		expect(presented.weeklyDashboard.payPeriodWeek).toBe(2);
	});

	it('accumulates biweekly gross from both service weeks including the current week', () => {
		const week1 = worked('2026-11-28', '08.00', '16.00');
		const week2 = worked('2026-12-05', '08.00', '16.00');
		const projection = projectEarnings([week1, week2], '2026-12-05', SCHEDULE);
		const presented = presentProjection(projection, '2026-12-05', [week1, week2]);
		expect(presented.weeklyDashboard.payPeriodNumber).toBe(26);
		expect(presented.weeklyDashboard.payPeriodWeek).toBe(2);
		expect(presented.weeklyDashboard.payPeriodGross).not.toBeNull();
		const week1View = presentProjection(projection, '2026-11-28', [week1, week2]);
		expect(week1View.weeklyDashboard.payPeriodGross).toBe(presented.weeklyDashboard.payPeriodGross);
		const settled = projection.settledWeeks.filter(
			(week) => week.weekStart === '2026-11-28' || week.weekStart === '2026-12-05'
		);
		const expected = settled.reduce((sum, week) => sum + (week.grossCents ?? 0), 0);
		expect(presented.weeklyDashboard.payPeriodGross).toBe(formatCents(expected));
	});

	it('exposes expandable day categories that reconcile with the weekly total', () => {
		const records = [
			worked('2026-10-07', '08.00', '17.00', 0),
			worked('2026-10-08', '08.00', '16.00', 0)
		];
		const projection = projectEarnings(records, '2026-10-10', SCHEDULE);
		const presented = presentProjection(projection, '2026-10-07', records);
		const week = projection.settledWeeks.find((row) => row.weekStart === '2026-10-03');
		expect(week).toBeTruthy();
		const dayCats = { straight: 0, overtime: 0, penalty: 0, extended: 0 };
		for (const day of week!.days) {
			dayCats.straight += day.categories.straight;
			dayCats.overtime += day.categories.overtime;
			dayCats.penalty += day.categories.penalty;
			dayCats.extended += day.categories.extended;
		}
		expect(dayCats.straight).toBe(week!.categories.straight);
		expect(dayCats.overtime).toBe(week!.categories.overtime);
		expect(dayCats.penalty).toBe(week!.categories.penalty);
		expect(dayCats.extended).toBe(week!.categories.extended);
		const longDay = presented.weeklyDashboard.days.find((day) => day.date === '2026-10-07');
		expect(longDay?.complete).toBe(true);
		expect(longDay?.workedHours).toBe('9.00');
		expect(longDay?.timeline.some((seg) => seg.kind === 'overtime')).toBe(true);
		expect(longDay?.payLines.some((line) => line.kind === 'overtime')).toBe(true);
		expect(longDay?.gross).not.toBeNull();
		expect(longDay?.timeline.map((seg) => seg.kind)).toEqual(
			expect.arrayContaining(['straight', 'overtime'])
		);
	});

	it('exposes cumulative weekly progress units for the segmented threshold bar', () => {
		const cases: { hours: number; units: number }[] = [
			{ hours: 0, units: 0 },
			{ hours: 39.99, units: 3999 },
			{ hours: 40, units: 4000 },
			{ hours: 47.84, units: 4784 },
			{ hours: 56, units: 5600 },
			{ hours: 60, units: 6000 },
			{ hours: 65.43, units: 6543 }
		];
		for (const sample of cases) {
			expect(sample.units).toBe(Math.round(sample.hours * 100));
		}
		const records = [
			worked('2026-10-03', '08.00', '16.00', 0),
			worked('2026-10-05', '08.00', '16.00', 0),
			worked('2026-10-06', '08.00', '16.00', 0),
			worked('2026-10-07', '08.00', '16.00', 0),
			worked('2026-10-08', '08.00', '16.00', 0)
		];
		const projection = projectEarnings(records, '2026-10-10', SCHEDULE);
		const presented = presentProjection(projection, '2026-10-03', records);
		expect(presented.weeklyDashboard.thresholds.progressUnits).toBe(4000);
		expect(presented.weeklyDashboard.weekHours).toBe('40.00');
		expect(presented.weeklyDashboard.selectedIsCurrent).toBe(false);
	});

	it('shows a warning instead of a silent dash for incomplete tours', () => {
		const records = [worked('2026-10-07', '08.00', null, 0)];
		const projection = projectEarnings(records, '2026-10-10', SCHEDULE);
		const presented = presentProjection(projection, '2026-10-07', records);
		const day = presented.weeklyDashboard.days.find((row) => row.date === '2026-10-07');
		expect(day?.complete).toBe(false);
		expect(day?.warning).toBe('Missing ET');
		expect(day?.warningDetail).toMatch(/End Tour/i);
		expect(presented.weeklyDashboard.partialTotals).toBe(false);
	});

	it('labels weekly totals as partial when incomplete shifts are excluded', () => {
		const records = [
			worked('2026-10-07', '08.00', '16.00', 0),
			worked('2026-10-08', '08.00', null, 0)
		];
		const projection = projectEarnings(records, '2026-10-10', SCHEDULE);
		const presented = presentProjection(projection, '2026-10-07', records);
		expect(presented.weeklyDashboard.partialTotals).toBe(true);
		expect(presented.weeklyDashboard.partialNote).toMatch(/Partial total/i);
		expect(presented.weeklyDashboard.weekHours).toBe('8.00');
	});

	it('presents a 0.01-hour meal from fractional 0.6 lunch minutes', () => {
		const records = [worked('2026-03-10', '09.83', '19.81', 0.01, '12.00')];
		const projection = projectEarnings(records, '2026-03-14', SCHEDULE);
		const presented = presentProjection(projection, '2026-03-10', records);
		const day = presented.weeklyDashboard.days.find((row) => row.date === '2026-03-10');
		expect(day?.mealHours).toBe('0.01');
		expect(day?.workedHours).toBe('9.97');
		expect(day?.complete).toBe(true);
	});

	it('exposes private notes on the day without changing pay math', () => {
		const records: TimelineRecord[] = [
			{
				kind: 'shift',
				date: '2026-11-28',
				start: '08.00',
				end: '12.00',
				lunchMinutes: 0,
				lunchStart: null,
				pageId: '11111111-1111-1111-1111-111111111111',
				privateNote: 'Synthetic note A.'
			},
			{
				kind: 'shift',
				date: '2026-11-28',
				start: '13.00',
				end: '17.00',
				lunchMinutes: 0,
				lunchStart: null,
				pageId: '22222222-2222-2222-2222-222222222222',
				privateNote: 'Synthetic note B.'
			}
		];
		const projection = projectEarnings(records, '2026-11-28', SCHEDULE);
		const stripped: TimelineRecord[] = records.map((record) => {
			if (record.kind !== 'shift') return record;
			return {
				kind: 'shift',
				date: record.date,
				start: record.start,
				end: record.end,
				lunchMinutes: record.lunchMinutes,
				lunchStart: record.lunchStart
			};
		});
		const withoutNotes = projectEarnings(stripped, '2026-11-28', SCHEDULE);
		expect(projection.currentWeek?.grossCents).toBe(withoutNotes.currentWeek?.grossCents);
		const presented = presentProjection(projection, '2026-11-28', records);
		const day = presented.weeklyDashboard.days.find((row) => row.date === '2026-11-28');
		expect(day?.hasPrivateNote).toBe(true);
		expect(day?.privateNotes).toEqual([
			{
				pageId: '11111111-1111-1111-1111-111111111111',
				text: 'Synthetic note A.',
				start: '8.00'
			},
			{
				pageId: '22222222-2222-2222-2222-222222222222',
				text: 'Synthetic note B.',
				start: '13.00'
			}
		]);
		expect(day?.fieldJournal).toEqual({
			pageId: '11111111-1111-1111-1111-111111111111',
			miles: null,
			weightLbs: null,
			publishPublic: false
		});
	});

	it('presents Field Journal fields from the first Notion-backed shift', () => {
		const records: TimelineRecord[] = [
			{
				kind: 'shift',
				date: '2026-11-28',
				start: '08.00',
				end: '12.00',
				lunchMinutes: 0,
				lunchStart: null,
				pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
				miles: 4.25,
				weightLbs: 201.5,
				publishPublic: true
			}
		];
		const presented = presentProjection(
			projectEarnings(records, '2026-11-28', SCHEDULE),
			'2026-11-28',
			records
		);
		const day = presented.weeklyDashboard.days.find((row) => row.date === '2026-11-28');
		expect(day?.fieldJournal).toEqual({
			pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
			miles: 4.25,
			weightLbs: 201.5,
			publishPublic: true
		});
	});
});

describe('shift premiums', () => {
	const rule = CARRIER_PAY_RULES[1];

	it('pays an early start for the exact night overlap', () => {
		const measured = measureShift(
			{ date: '2026-10-06', start: '05:00', end: '14:00', lunchMinutes: 30, lunchStart: '11:00' },
			rule
		);
		expect(measured.status).toBe('complete');
		expect(measured.nightUnits).toBe(100);
		expect(measured.paidUnits).toBe(850);
	});

	it('drops night differential inside the 0.08-hour fringe', () => {
		const early = measureShift(
			{ date: '2026-10-06', start: '05:55', end: '14:00', lunchMinutes: 0, lunchStart: null },
			rule
		);
		const earlier = measureShift(
			{ date: '2026-10-06', start: '05:54', end: '14:00', lunchMinutes: 0, lunchStart: null },
			rule
		);
		const late = measureShift(
			{ date: '2026-10-06', start: '08:00', end: '18:05', lunchMinutes: 0, lunchStart: null },
			rule
		);
		const later = measureShift(
			{ date: '2026-10-06', start: '08:00', end: '18:06', lunchMinutes: 0, lunchStart: null },
			rule
		);
		expect(early.nightUnits).toBe(0);
		expect(earlier.nightUnits).toBe(10);
		expect(late.nightUnits).toBe(0);
		expect(later.nightUnits).toBe(10);
	});

	it('counts a late finish and a no-lunch tour', () => {
		const late = measureShift(
			{ date: '2026-10-07', start: '09:00', end: '19:30', lunchMinutes: 30, lunchStart: '12:00' },
			rule
		);
		const noLunch = measureShift(
			{ date: '2026-10-07', start: '08:00', end: '16:30', lunchMinutes: 0, lunchStart: null },
			rule
		);
		expect(late.nightUnits).toBe(150);
		expect(late.paidUnits).toBe(1_000);
		expect(noLunch.nightUnits).toBe(0);
		expect(noLunch.paidUnits).toBe(850);
	});

	it('keeps a night tour exact when the meal can only sit inside it', () => {
		const measured = measureShift(
			{ date: '2026-10-07', start: '19:00', end: '03:00', lunchMinutes: 30, lunchStart: null },
			rule
		);
		expect(measured.status).toBe('complete');
		expect(measured.paidUnits).toBe(750);
		expect(measured.nightUnits).toBe(750);
	});

	it('changes night differential when lunch is late', () => {
		const late = measureShift(
			{ date: '2026-10-08', start: '14:00', end: '22:30', lunchMinutes: 30, lunchStart: '18:30' },
			rule
		);
		const early = measureShift(
			{ date: '2026-10-08', start: '14:00', end: '22:30', lunchMinutes: 30, lunchStart: '14:30' },
			rule
		);
		expect(late.nightUnits).toBe(400);
		expect(early.nightUnits).toBe(450);
	});

	it('flags an unknown lunch that could change night differential', () => {
		const measured = measureShift(
			{ date: '2026-10-08', start: '14:00', end: '22:30', lunchMinutes: 30, lunchStart: null },
			rule
		);
		expect(measured.status).toBe('incomplete');
		expect(measured.reasons).toContain('lunch-timing-unknown');
		expect(measured.paidUnits).toBe(800);
		expect(measured.nightUnits).toBeNull();
	});

	it('does not need a lunch start when the tour stays in the daytime', () => {
		const measured = measureShift(
			{ date: '2026-10-07', start: '08:00', end: '16:30', lunchMinutes: 30, lunchStart: null },
			rule
		);
		expect(measured.status).toBe('complete');
		expect(measured.nightUnits).toBe(0);
		expect(measured.paidUnits).toBe(800);
	});

	it('crosses midnight without dropping the night hours', () => {
		const measured = measureShift(
			{ date: '2026-10-07', start: '22:00', end: '06:30', lunchMinutes: 0, lunchStart: null },
			rule
		);
		expect(measured.status).toBe('complete');
		expect(measured.paidUnits).toBe(850);
		expect(measured.nightUnits).toBe(800);
	});

	it('does not invent a missing ring or a missing meal', () => {
		expect(
			measureShift(
				{ date: '2026-10-07', start: '08:00', end: null, lunchMinutes: 0, lunchStart: null },
				rule
			).reasons
		).toContain('missing-end');
		expect(
			measureShift(
				{ date: '2026-10-07', start: null, end: '16:00', lunchMinutes: 0, lunchStart: null },
				rule
			).reasons
		).toContain('missing-start');
		const missingLunch = measureShift(
			{ date: '2026-10-07', start: '08:00', end: '16:30', lunchMinutes: null, lunchStart: null },
			rule
		);
		expect(missingLunch.reasons).toContain('missing-lunch');
		expect(missingLunch.paidUnits).toBeNull();
	});
});

describe('weekly premiums and projection', () => {
	it('splits a tour across straight time, overtime, penalty, and the 12-hour rate', () => {
		const projection = projectEarnings(
			[worked('2026-10-08', '07:00', '20:00')],
			'2026-10-17',
			SCHEDULE
		);
		const week = projection.history[0];
		expect(week?.grossCents).toBe(52_700);
		expect(projection.currentWeek).toBeNull();
	});

	it('moves weekly hours over 56 onto penalty without paying the same hour twice', () => {
		const records = [
			'2026-10-03',
			'2026-10-04',
			'2026-10-05',
			'2026-10-06',
			'2026-10-07',
			'2026-10-08',
			'2026-10-09'
		].map((date, index) => worked(date, '08:00', index === 6 ? '17:00' : '16:00'));
		const projection = projectEarnings(records, '2026-10-17', SCHEDULE);
		expect(projection.history[0]?.grossCents).toBe(204_000);
		expect(projection.cumulativeGrossCents).toBe(204_000);
	});

	it('withholds penalty overtime in December and keeps the rate past 12 hours', () => {
		const flat = {
			rules: CARRIER_PAY_RULES,
			rates: [{ effective: '2020-01-01', hourlyCents: 3_000, nightDifferentialCents: 100 }]
		};
		const december = projectEarnings([worked('2026-12-02', '08:00', '21:00')], '2026-12-12', flat);
		const before = projectEarnings([worked('2025-06-03', '08:00', '21:00')], '2025-06-14', flat);
		expect(december.history[0]?.grossCents).toBe(49_800);
		expect(before.history[0]?.grossCents).toBe(51_300);
	});

	it('uses the rate in effect on the service day', () => {
		const projection = projectEarnings(
			[worked('2026-10-30', '08:00', '16:00'), worked('2026-11-02', '08:00', '16:00')],
			'2026-11-07',
			SCHEDULE
		);
		expect(projection.cumulativeGrossCents).toBe(49_200);
		expect(projection.projectedAnnualGrossCents).toBe(roundDiv(49_200 * 52, 2));
	});

	it('prefers reconciled earnings and labels clock-ring weeks as estimates', () => {
		const projection = projectEarnings(
			[{ ...worked('2026-10-07', '08:00', '16:00'), reconciledCents: 20_000 }],
			'2026-10-17',
			SCHEDULE
		);
		expect(projection.history[0]?.grossCents).toBe(20_000);
		expect(projection.history[0]?.source).toBe('verified');
		expect(projection.verifiedGrossCents).toBe(20_000);
		expect(projection.estimatedGrossCents).toBe(0);
	});

	it('annualizes finished weeks and keeps the open week out of the average', () => {
		const projection = projectEarnings(
			[
				worked('2026-11-02', '08:00', '16:00'),
				...Array.from({ length: 7 }, (_, offset) => ({
					kind: 'non-working' as const,
					date: `2026-11-${String(7 + offset).padStart(2, '0')}`
				})),
				worked('2026-11-28', '08:00', '20:00')
			],
			'2026-11-28',
			SCHEDULE
		);
		expect(projection.completedWeeks).toBe(2);
		expect(projection.cumulativeGrossCents).toBe(25_200);
		expect(projection.averageWeeklyGrossCents).toBe(12_600);
		expect(projection.projectedAnnualGrossCents).toBe(12_600 * 52);
		expect(projection.averageMonthlyGrossCents).toBe(roundDiv(12_600 * 52, 12));
		expect(projection.projectionChangeCents).toBe(12_600 * 52 - 25_200 * 52);
		// November 28 starts the announced 2026 penalty exclusion.
		expect(projection.currentWeek?.grossCents).toBe(44_360);
		expect(projection.calendarYearForecastCents).not.toBe(
			(projection.cumulativeGrossCents ?? 0) + (projection.currentWeek?.grossCents ?? 0)
		);
		const presented = presentProjection(projection);
		expect(presented.direction).toBe('down');
		expect(presented.annual).toBe('$6,552.00');
		expect(presented.composition).toContain('clock rings');
	});

	it('leaves a gap, a missing ring, and an unresolved lunch out of the average', () => {
		const projection = projectEarnings(
			[
				worked('2026-10-05', '08:00', '16:00'),
				worked('2026-10-19', '08:00', '16:00'),
				worked('2026-10-26', '08:00', null),
				worked('2026-11-02', '14:00', '22:30', 30, null)
			],
			'2026-11-14',
			SCHEDULE
		);
		expect(projection.completedWeeks).toBe(2);
		expect(projection.excludedWeeks.map((week) => week.weekStart)).toEqual([
			'2026-10-24',
			'2026-10-31'
		]);
		expect(projection.cumulativeGrossCents).toBe(48_000);
	});

	it('includes paid leave and a confirmed week off', () => {
		const records: TimelineRecord[] = [
			{ kind: 'paid-leave', date: '2026-10-05', paidUnits: 800 },
			worked('2026-10-06', '08:00', '16:00')
		];
		for (let offset = 0; offset < 7; offset += 1) {
			const day = 10 + offset;
			records.push({ kind: 'non-working', date: `2026-10-${day}` });
		}
		const projection = projectEarnings(records, '2026-10-24', SCHEDULE);
		expect(projection.completedWeeks).toBe(2);
		expect(projection.cumulativeGrossCents).toBe(48_000);
		expect(projection.averageWeeklyUnits).toBe(400);
		expect(projection.history[0]?.paidUnits).toBe(1600);
		expect(projection.history[0]?.workedUnits).toBe(800);
	});

	it('withholds the rolling annual figure until eight finished weeks exist', () => {
		const records: TimelineRecord[] = [];
		for (let week = 0; week < 8; week += 1) {
			const day = 3 + week * 7;
			const date = new Date(Date.UTC(2026, 9, day));
			const iso = date.toISOString().slice(0, 10);
			records.push(worked(iso, '08:00', '16:00'));
		}
		const short = projectEarnings(records.slice(0, 7), '2026-12-05', SCHEDULE);
		const full = projectEarnings(records, '2026-12-05', SCHEDULE);
		expect(short.rollingEightWeekAnnualCents).toBeNull();
		expect(full.completedWeeks).toBe(8);
		expect(full.rollingEightWeekAnnualCents).toBe(full.projectedAnnualGrossCents);
	});

	it('does not double-count the open week in the calendar-year forecast', () => {
		const projection = projectEarnings(
			[worked('2026-11-02', '08:00', '16:00'), worked('2026-11-28', '08:00', '20:00')],
			'2026-11-28',
			SCHEDULE
		);
		expect(projection.calendarYearForecastCents).toBe(25_200 + roundDiv(25_200 * 34, 7));
		expect(projection.currentWeek?.paidUnits).toBe(1_200);
	});
});

describe('paid leave from the Carrier Log', () => {
	it('prices a leave-only row at straight time and credits the weekly paid-hour threshold, not worked hours', () => {
		const { records } = parsePayrollPages([
			{
				properties: {
					Date: { date: { start: '2026-10-03' } },
					'Paid Leave Hours': { number: 8 }
				}
			}
		]);
		expect(records).toEqual([{ kind: 'paid-leave', date: '2026-10-03', paidUnits: 800 }]);
		for (let day = 5; day <= 9; day++) {
			records.push(worked(`2026-10-0${day}`, '08:00', '16:00'));
		}
		const projection = projectEarnings(records, '2026-10-17', SCHEDULE);
		expect(projection.history[0]).toMatchObject({
			paidUnits: 4800,
			workedUnits: 4000,
			grossCents: 156000
		});
		expect(projection.averageWeeklyUnits).toBe(4000);
		expect(projection.projectedAnnualGrossCents).toBe(156000 * 52);
		const view = presentProjection(projection, '2026-10-03', records);
		expect(view.weeklyDashboard).toMatchObject({
			weekHours: '40.00',
			weekPaidHours: '48.00',
			weekLeaveHours: '8.00'
		});
		expect(view.weeklyDashboard.thresholds.progressUnits).toBe(4800);
		expect(view.weeklyDashboard.days[0]).toMatchObject({
			workedHours: '0.00',
			paidLeaveHours: '8.00',
			gross: '$240.00',
			complete: true,
			warning: null,
			amazon: false
		});
	});

	it('preserves both work and leave on a partial-leave day', () => {
		const { records } = parsePayrollPages([
			{
				properties: {
					Date: { date: { start: '2026-10-05' } },
					'Paid Leave Hours': { number: 4 },
					'Start Time': { rich_text: [{ plain_text: '08:00' }] },
					'End Time': { rich_text: [{ plain_text: '12:00' }] },
					'Lunch Minutes': { number: 0 }
				}
			}
		]);
		const projection = projectEarnings(records, '2026-10-17', SCHEDULE);
		expect(projection.history[0]).toMatchObject({
			paidUnits: 800,
			workedUnits: 400,
			grossCents: 24000
		});
		const day = presentProjection(projection, '2026-10-03', records).weeklyDashboard.days[2];
		expect(day).toMatchObject({
			workedHours: '4.00',
			paidLeaveHours: '4.00',
			gross: '$240.00',
			complete: true
		});
		expect(day.payLines.map((line) => line.label)).toEqual(['Paid leave', 'Straight time']);
	});

	it('does not count a Sunday leave or blank row as an Amazon assignment', () => {
		const { records } = parsePayrollPages([
			{
				properties: { Date: { date: { start: '2026-10-04' } }, 'Paid Leave Hours': { number: 8 } }
			},
			{ properties: { Date: { date: { start: '2026-10-11' } } } }
		]);
		const projection = projectEarnings(records, '2026-10-17', SCHEDULE);
		expect(projection.amazon.assignments).toBe(0);
		expect(projection.history[0]?.workedUnits).toBe(0);
	});

	it('excludes a week with invalid explicit paid leave rather than pricing it as zero', () => {
		const { records } = parsePayrollPages([
			{
				properties: {
					Date: { date: { start: '2026-10-05' } },
					'Paid Leave Hours': { number: -8 }
				}
			}
		]);
		const projection = projectEarnings(records, '2026-10-17', SCHEDULE);
		expect(projection.completedWeeks).toBe(0);
		expect(projection.excludedWeeks[0]?.reasons).toContain('invalid-leave');
	});
});

describe('notion payroll reader', () => {
	it('asks for clock columns, private notes, and Field Journal fields, and ignores legacy hour fields', () => {
		expect([...PAYROLL_PROPERTY_NAMES]).toEqual([
			'Date',
			'Start Time',
			'End Time',
			'Lunch Minutes',
			'Lunch Start',
			'Amazon Delivery',
			'Private Note',
			'Miles Walked',
			'Weight Lbs',
			'Publish Public'
		]);
		expect(JOURNAL_PROPERTY_NAMES).toEqual([
			'Date',
			'Miles Walked',
			'Publish Public',
			'Weight Lbs'
		]);
		expect(JOURNAL_PROPERTY_NAMES).not.toContain('Start Time');
		expect(JOURNAL_PROPERTY_NAMES).not.toContain('Hours Worked');
		expect(JOURNAL_PROPERTY_NAMES).not.toContain('Amazon Delivery');
		expect(JOURNAL_PROPERTY_NAMES).not.toContain('PTF Hourly Rate');
		expect(JOURNAL_PROPERTY_NAMES).not.toContain('Private Note');
		const parsed = parsePayrollPages([
			{
				id: 'page-with-note',
				properties: {
					Date: { date: { start: '2026-10-07' } },
					'Start Time': { rich_text: [{ plain_text: '08:00' }] },
					'End Time': { rich_text: [{ plain_text: '16:00' }] },
					'Lunch Minutes': { number: 0 },
					'Lunch Start': { rich_text: [] },
					'Private Note': { rich_text: [{ plain_text: 'Synthetic steward note.' }] },
					'Miles Walked': { number: null },
					'Weight Lbs': { number: 205.2 },
					'Publish Public': { checkbox: true },
					'Hours Worked': { number: 1 },
					'Night Hours': { number: 5 }
				}
			}
		]);
		expect(parsed.records[0]).toMatchObject({
			kind: 'shift',
			pageId: 'page-with-note',
			privateNote: 'Synthetic steward note.',
			miles: null,
			weightLbs: 205.2,
			publishPublic: true
		});
		const projection = projectEarnings(parsed.records, '2026-10-17', SCHEDULE);
		expect(projection.history[0]?.paidUnits).toBe(800);
		expect(projection.history[0]?.grossCents).toBe(24_000);
	});

	it('keeps the payroll query off the public property list', async () => {
		const calls: string[] = [];
		const fetcher: NotionFetcher = async (url) => {
			calls.push(url);
			if (url.includes('/query')) {
				return Response.json({ results: [], has_more: false, next_cursor: null });
			}
			return Response.json({
				data_sources: [{ id: 'source-1' }],
				properties: {
					Date: { id: 'date-id', type: 'date' },
					'Start Time': { id: 'start-id', type: 'rich_text' },
					'End Time': { id: 'end-id', type: 'rich_text' },
					'Lunch Minutes': { id: 'lunch-id', type: 'number' },
					'Lunch Start': { id: 'lunch-start-id', type: 'rich_text' },
					'Amazon Delivery': { id: 'amazon-id', type: 'checkbox' },
					'Hours Worked': { id: 'legacy-hours', type: 'number' },
					'Night Hours': { id: 'legacy-night', type: 'number' },
					'Paid Leave Hours': { id: 'leave-id', type: 'number' },
					'Private Note': { id: 'private-note', type: 'rich_text' },
					'Miles Walked': { id: 'miles-id', type: 'number' },
					'Weight Lbs': { id: 'weight-id', type: 'number' },
					'Publish Public': { id: 'public-id', type: 'checkbox' }
				}
			});
		};
		const page = await loadPayroll({
			source: 'notion',
			apiKey: 'secret',
			databaseId: 'db',
			fetcher,
			devMode: true,
			allowFixture: false,
			authorized: true,
			today: '2026-11-28',
			rateTable: JSON.stringify(RATES)
		});
		expect(page.status).toBe('empty');
		const query = calls.find((url) => url.includes('/query'));
		expect(query).toContain('filter_properties=start-id');
		expect(query).toContain('filter_properties=lunch-start-id');
		expect(query).toContain('filter_properties=amazon-id');
		expect(query).toContain('filter_properties=private-note');
		expect(query).toContain('filter_properties=miles-id');
		expect(query).toContain('filter_properties=weight-id');
		expect(query).toContain('filter_properties=public-id');
		expect(query).toContain('filter_properties=leave-id');
		expect(JOURNAL_PROPERTY_NAMES).not.toContain('Paid Leave Hours');
		expect(query).not.toContain('legacy-hours');
		expect(query).not.toContain('legacy-night');
	});

	it('stays hidden until the session gate has opened it', async () => {
		const hidden = await loadPayroll({
			devMode: true,
			source: 'fixture',
			allowFixture: true
		});
		expect(hidden.status).toBe('hidden');
		const open = await loadPayroll({
			devMode: false,
			source: 'fixture',
			allowFixture: true,
			authorized: true
		});
		expect(open.status).toBe('ok');
	});

	it('reads official history from the private store and ignores a production file path', async () => {
		let reads = 0;
		const page = await loadPayroll({
			devMode: false,
			authorized: true,
			historyFile: '.payroll/carrier-payroll-history-2026.json',
			today: '2026-10-31',
			historyStore: {
				async get(key) {
					reads += 1;
					expect(key).toBe(PAYROLL_HISTORY_KV_KEY);
					return sampleHistory();
				}
			}
		});
		expect(reads).toBe(1);
		expect(page.status).toBe('ok');
		if (page.status !== 'ok') return;
		expect(page.view.official?.gross).toBe('$495.00');
	});

	it('prefers the local history file in development', async () => {
		const directory = mkdtempSync(join(tmpdir(), 'payroll-history-'));
		const file = join(directory, 'history.json');
		writeFileSync(file, sampleHistory());
		try {
			let reads = 0;
			const page = await loadPayroll({
				devMode: true,
				authorized: true,
				historyFile: file,
				today: '2026-10-31',
				historyStore: {
					async get() {
						reads += 1;
						return null;
					}
				}
			});
			expect(reads).toBe(0);
			expect(page.status).toBe('ok');
			if (page.status !== 'ok') return;
			expect(page.view.official?.gross).toBe('$495.00');
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	});

	it('fails closed in production when history is only a local file', async () => {
		const page = await loadPayroll({
			devMode: false,
			authorized: true,
			historyFile: '.payroll/carrier-payroll-history-2026.json',
			apiKey: 'secret',
			databaseId: 'db',
			fetcher: async () => {
				throw new Error('notion should not be called');
			}
		});
		expect(page.status).toBe('unavailable');
	});

	it('rejects a malformed rate table instead of inventing a wage', () => {
		expect(parseRateTable('[{"hourlyCents":1}]')).toBeNull();
		expect(parseRateTable(undefined)).toEqual([]);
	});

	it('builds a fixture projection with a separate open week', () => {
		const projection = projectEarnings(fixturePayrollRecords(), PAYROLL_FIXTURE_TODAY, SCHEDULE);
		expect(projection.completedWeeks).toBeGreaterThanOrEqual(8);
		expect(projection.currentWeek?.weekStart).toBe(PAYROLL_FIXTURE_TODAY);
		expect(projection.excludedWeeks.length).toBeGreaterThan(0);
		expect(projection.rollingEightWeekAnnualCents).not.toBeNull();
	});

	it('keeps the payroll engine off the browser page', () => {
		const page = readFileSync(
			new URL('../../../routes/(marketing)/payroll/+page.svelte', import.meta.url),
			'utf8'
		);
		expect(page.includes('$lib/server/payroll')).toBe(false);
		expect(page.includes('Hours Worked')).toBe(false);
		expect(page.includes('?view=earnings')).toBe(true);
		expect(page.includes('day-timeline')).toBe(true);
		expect(page.includes('timecard-week-nav')).toBe(true);
		expect(page.includes('pay-breakdown')).toBe(true);
		expect(page.includes('$lib/payroll/weekly-progress')).toBe(true);
		expect(page.includes('autocomplete="current-password"')).toBe(true);
		expect(page.includes('?/login')).toBe(true);
		expect(page.includes('method="POST"')).toBe(true);
		expect(page.includes('Amazon delivery')).toBe(true);
		expect(page.includes('426bc620')).toBe(false);
		expect(page.includes('Begin Tour (BT)')).toBe(true);
		expect(page.includes('No unpaid lunch')).toBe(true);
		expect(page.includes('USPS reported')).toBe(false);
		expect(page.includes('?/addEntry')).toBe(true);
		expect(page.includes('Rural carrier')).toBe(true);
		expect(page.includes('?/saveCrossCraft')).toBe(false);
		expect(page.includes('?/saveFieldJournal')).toBe(false);
		expect(page.includes('?/savePrivateNote')).toBe(false);
		expect(page.includes('weekly-reconciliation')).toBe(false);
		const route = readFileSync(
			new URL('../../../routes/(marketing)/payroll/+page.server.ts', import.meta.url),
			'utf8'
		);
		expect(route.includes('authorization')).toBe(false);
		expect(route.indexOf("gate !== 'open'")).toBeLessThan(route.indexOf('await loadPayroll'));
	});
});

function sampleHistory(): string {
	return JSON.stringify({
		version: 1,
		classification: 'ptf-city-carrier',
		step: 'B',
		extendedOvertimeValidated: false,
		rates: [
			{
				effective: '2026-01-01',
				hourlyCents: 3_000,
				annualSalaryCents: 3_000 * 2_080,
				nightDifferentialCents: 100
			}
		],
		statements: [
			{
				payPeriod: 1,
				year: 2026,
				payDate: '2026-10-23',
				periodStart: '2026-10-03',
				periodEnd: '2026-10-16',
				grossCents: 49_500,
				netCents: 40_000,
				yearToDateGrossCents: 49_500,
				yearToDateNetCents: 40_000,
				weeks: [
					{ index: 1, lines: [{ code: '052', units: 800, cents: 24_000 }] },
					{
						index: 2,
						lines: [
							{ code: '052', units: 800, cents: 24_000 },
							{ code: '076', units: 800, cents: 0 },
							{ code: '072', units: 200, cents: 1_500 },
							{ code: 'FLSA', units: null, cents: 0 }
						]
					}
				]
			}
		]
	});
}

const PTF_SCHEDULE = {
	rules: CARRIER_PAY_RULES,
	rates: [
		{
			effective: '2026-01-01',
			hourlyCents: 2_088,
			baseHourlyCents: 2_000,
			nightDifferentialCents: 100,
			annualSalaryCents: 4_160_000,
			name: 'Step B baseline',
			payStep: 'B',
			notes:
				'Historical baseline. Date is the first covered pay-period start, not a verified personnel-action effective date.',
			payPeriodBaseline: true
		}
	],
	origin: 'notion' as const
};

function ring(date: string, start: string, end: string, amazon: boolean): TimelineRecord {
	return { kind: 'shift', date, start, end, lunchMinutes: 0, lunchStart: null, amazon };
}

describe('Amazon delivery and PTF holiday pay', () => {
	it('counts Sunday tours as Amazon and preserves the weekday checkbox', () => {
		expect(amazonDeliveryForNewEntry('2026-10-04', undefined)).toBe(true);
		expect(amazonDeliveryForNewEntry('2026-10-04', false)).toBe(true);
		expect(amazonDeliveryForNewEntry('2026-10-07', undefined)).toBe(false);
		expect(amazonDeliveryForNewEntry('2026-10-07', true)).toBe(true);
		expect(amazonDeliveryForNewEntry('2026-11-26', undefined)).toBe(false);
		expect(amazonDeliveryForNewEntry('2026-12-25', undefined)).toBe(false);
	});

	it('counts stored Sunday tours as Amazon even when the checkbox is missing or off', () => {
		const sunday = parsePayrollPages([
			{
				properties: {
					Date: { date: { start: '2026-10-04' } },
					'Start Time': { rich_text: [{ plain_text: '08:00' }] },
					'End Time': { rich_text: [{ plain_text: '16:00' }] },
					'Lunch Minutes': { number: 0 },
					'Lunch Start': { rich_text: [] }
				}
			}
		]);
		const cleared = parsePayrollPages([
			{
				properties: {
					Date: { date: { start: '2026-10-04' } },
					'Start Time': { rich_text: [{ plain_text: '08:00' }] },
					'End Time': { rich_text: [{ plain_text: '16:00' }] },
					'Lunch Minutes': { number: 0 },
					'Amazon Delivery': { checkbox: false }
				}
			}
		]);
		expect(sunday.records[0]).toMatchObject({ amazon: true });
		expect(cleared.records[0]).toMatchObject({ amazon: true });
	});

	it('classifies Sunday tours as Amazon without changing Sunday premium or weekday earnings', () => {
		const sundayAmazon = projectEarnings(
			[ring('2026-10-04', '08:00', '16:00', true)],
			'2026-10-17',
			PTF_SCHEDULE
		);
		const weekdayAmazon = projectEarnings(
			[ring('2026-10-07', '08:00', '16:00', true)],
			'2026-10-17',
			PTF_SCHEDULE
		);
		const plainSunday = projectEarnings(
			[ring('2026-10-04', '08:00', '16:00', false)],
			'2026-10-17',
			PTF_SCHEDULE
		);
		expect(sundayAmazon.history[0]?.grossCents).toBe(20_704);
		expect(plainSunday.history[0]?.grossCents).toBe(20_704);
		expect(weekdayAmazon.history[0]?.grossCents).toBe(16_704);
		expect(sundayAmazon.amazon).toMatchObject({
			assignments: 1,
			paidUnits: 800,
			grossCents: 20_704
		});
		expect(weekdayAmazon.amazon).toMatchObject({
			assignments: 1,
			paidUnits: 800,
			grossCents: 16_704
		});
		expect(plainSunday.amazon.assignments).toBe(1);
		expect(plainSunday.amazon.grossCents).toBe(20_704);
		const sundayWeek = settleTimeline(
			[ring('2026-10-04', '08:00', '16:00', true)],
			'2026-10-17',
			PTF_SCHEDULE
		);
		const weekdayWeek = settleTimeline(
			[ring('2026-10-07', '08:00', '16:00', true)],
			'2026-10-17',
			PTF_SCHEDULE
		);
		expect(sundayWeek[0]?.categories.sunday).toBe(800);
		expect(weekdayWeek[0]?.categories.sunday).toBe(0);
		expect(weekdayWeek[0]?.categories.christmas).toBe(0);
	});

	it('counts holiday Amazon work without adding holiday-worked pay, except December 25', () => {
		const thanksgiving = projectEarnings(
			[ring('2026-11-26', '08:00', '16:00', true)],
			'2026-12-05',
			PTF_SCHEDULE
		);
		const christmas = projectEarnings(
			[ring('2026-12-25', '08:00', '16:00', true)],
			'2027-01-02',
			PTF_SCHEDULE
		);
		expect(thanksgiving.history[0]?.grossCents).toBe(16_704);
		expect(thanksgiving.amazon).toMatchObject({
			assignments: 1,
			paidUnits: 800,
			grossCents: 16_704
		});
		expect(christmas.history[0]?.grossCents).toBe(25_056);
		expect(christmas.amazon.grossCents).toBe(25_056);
		const christmasWeek = settleTimeline(
			[ring('2026-12-25', '08:00', '16:00', true)],
			'2027-01-02',
			PTF_SCHEDULE
		);
		expect(christmasWeek[0]?.categories.christmas).toBe(800);
		expect(christmasWeek[0]?.categories.sunday).toBe(0);
	});

	it('uses the base hourly rate for overtime and leaves the holiday portion out', () => {
		const projection = projectEarnings(
			[ring('2026-10-07', '08:00', '18:00', false)],
			'2026-10-17',
			PTF_SCHEDULE
		);
		expect(projection.history[0]?.grossCents).toBe(22_704);
	});

	it('reads dollar amounts from the pay-rate database and keeps the baseline label', () => {
		expect(dollarsToCents(20.88)).toBe(2_088);
		expect(dollarsToCents(1.06)).toBe(106);
		expect(dollarsToCents(1.065)).toBe(107);
		const parsed = parsePayRatePages([
			{
				properties: {
					Name: { title: [{ plain_text: 'Step B baseline' }] },
					'Effective Date': { date: { start: '2026-05-16' } },
					'Pay Step': { rich_text: [{ plain_text: 'B' }] },
					'PTF Hourly Rate': { number: 20.88 },
					'Equivalent FTR Annual Salary': { number: 41600 },
					'Night Differential Rate': { number: 1 },
					Notes: {
						rich_text: [
							{
								plain_text:
									'Date is the first covered pay-period start, not a verified personnel-action effective date.'
							}
						]
					}
				}
			}
		]);
		expect(parsed?.[0]).toMatchObject({
			effective: '2026-05-16',
			hourlyCents: 2_088,
			baseHourlyCents: 2_000,
			nightDifferentialCents: 100,
			annualSalaryCents: 4_160_000,
			payStep: 'B',
			payPeriodBaseline: true
		});
		expect(parsePayRatePages([])).toEqual([]);
		expect(
			parsePayRatePages([
				{
					properties: {
						Name: { title: [{ plain_text: 'Missing annual' }] },
						'Effective Date': { date: { start: '2026-05-16' } },
						'Pay Step': { rich_text: [{ plain_text: 'B' }] },
						'PTF Hourly Rate': { number: 20.88 },
						'Equivalent FTR Annual Salary': { number: null },
						'Night Differential Rate': { number: 1 },
						Notes: { rich_text: [] }
					}
				}
			])
		).toBeNull();
	});

	it('prices the log from the pay-rate database and does not fall back to the JSON table', async () => {
		const fetcher: NotionFetcher = async (url, init) => {
			const rates = url.includes('rates-db') || url.includes('rates-source');
			if (!url.includes('/query')) {
				return Response.json({
					data_sources: [{ id: rates ? 'rates-source' : 'journal-source' }],
					properties: rates
						? {
								Name: { id: 'name-id', type: 'title' },
								'Effective Date': { id: 'effective-id', type: 'date' },
								'Pay Step': { id: 'step-id', type: 'rich_text' },
								'PTF Hourly Rate': { id: 'ptf-id', type: 'number' },
								'Equivalent FTR Annual Salary': { id: 'annual-id', type: 'number' },
								'Night Differential Rate': { id: 'night-id', type: 'number' },
								Notes: { id: 'notes-id', type: 'rich_text' }
							}
						: {
								Date: { id: 'date-id', type: 'date' },
								'Start Time': { id: 'start-id', type: 'rich_text' },
								'End Time': { id: 'end-id', type: 'rich_text' },
								'Lunch Minutes': { id: 'lunch-id', type: 'number' },
								'Lunch Start': { id: 'lunch-start-id', type: 'rich_text' },
								'Amazon Delivery': { id: 'amazon-id', type: 'checkbox' },
								'Private Note': { id: 'private-note', type: 'rich_text' },
								'Miles Walked': { id: 'miles-id', type: 'number' },
								'Weight Lbs': { id: 'weight-id', type: 'number' },
								'Publish Public': { id: 'public-id', type: 'checkbox' }
							}
				});
			}
			const body = JSON.parse(String(init?.body ?? '{}')) as {
				filter?: { or?: { property?: string }[] };
			};
			if (rates) {
				expect(body.filter?.or?.[0]?.property).toBe('Effective Date');
				return Response.json({
					results: [
						{
							properties: {
								Name: { title: [{ plain_text: 'Step B baseline' }] },
								'Effective Date': { date: { start: '2026-05-16' } },
								'Pay Step': { rich_text: [{ plain_text: 'B' }] },
								'PTF Hourly Rate': { number: 20.88 },
								'Equivalent FTR Annual Salary': { number: 41600 },
								'Night Differential Rate': { number: 1 },
								Notes: {
									rich_text: [
										{
											plain_text:
												'Date is the first covered pay-period start, not a verified personnel-action effective date.'
										}
									]
								}
							}
						}
					],
					has_more: false,
					next_cursor: null
				});
			}
			expect(body.filter?.or?.[0]?.property).toBe('Date');
			return Response.json({
				results: [
					{
						properties: {
							Date: { date: { start: '2026-10-07' } },
							'Start Time': { rich_text: [{ plain_text: '08:00' }] },
							'End Time': { rich_text: [{ plain_text: '16:00' }] },
							'Lunch Minutes': { number: 0 },
							'Lunch Start': { rich_text: [] },
							'Amazon Delivery': { checkbox: true }
						}
					}
				],
				has_more: false,
				next_cursor: null
			});
		};
		const page = await loadPayroll({
			apiKey: 'secret',
			databaseId: 'journal-db',
			payRatesDatabaseId: 'rates-db',
			fetcher,
			devMode: true,
			allowFixture: false,
			authorized: true,
			today: '2026-10-17',
			rateTable: JSON.stringify([
				{ effective: '2026-01-01', hourlyCents: 9_999, nightDifferentialCents: 1 }
			])
		});
		expect(page.status).toBe('ok');
		if (page.status !== 'ok') return;
		expect(page.view.cumulative).toBe('$167.04');
		expect(page.view.paySettings.intro).toContain('Carrier Pay Rates');
		expect(page.view.paySettings.rates[0]?.baseline).toBe(true);
		expect(page.view.paySettings.rates[0]?.effective).toBe('2026-05-16');
		expect(page.view.amazon.assignments).toBe(1);
		expect(page.view.amazon.hours).toBe('8.00');
		expect(page.view.amazon.gross).toBe('$167.04');
		expect(JSON.stringify(page.view)).not.toContain('9999');
	});
});

describe('official statements and unrounded premiums', () => {
	it('rounds a premium line from the unrounded annual salary', () => {
		const fraction = { numerator: 3, denominator: 2 };
		expect(premiumCents(1033, 4_000_000, fraction)).toBe(29_798);
		expect(roundDiv(1033 * 1_923 * 3, 200)).not.toBe(29_798);
	});

	it('pays overtime from the annual salary when the posted rate includes holiday pay', () => {
		const projection = projectEarnings([worked('2026-10-08', '08:00', '17:00')], '2026-10-17', {
			rules: CARRIER_PAY_RULES,
			rates: [
				{
					effective: '2026-01-01',
					hourlyCents: 2_000,
					annualSalaryCents: 4_000_000,
					nightDifferentialCents: 0
				}
			]
		});
		expect(projection.history[0]?.grossCents).toBe(18_885);
	});

	it('counts paid leave in order so a later leave day does not move earlier work into overtime', () => {
		const records: TimelineRecord[] = [
			worked('2026-10-10', '08:00', '16:00'),
			worked('2026-10-12', '08:00', '16:00'),
			worked('2026-10-13', '08:00', '16:00'),
			worked('2026-10-14', '08:00', '16:00'),
			worked('2026-10-15', '08:00', '16:00'),
			{ kind: 'paid-leave', date: '2026-10-16', paidUnits: 800 }
		];
		const projection = projectEarnings(records, '2026-10-24', SCHEDULE);
		expect(projection.history[0]?.grossCents).toBe(144_000);
	});

	it('keeps Sunday premium inside working hours and out of the working-hour total', () => {
		const [week] = settleTimeline([worked('2026-10-04', '08:00', '16:00')], '2026-10-17', SCHEDULE);
		expect(week?.categories.straight).toBe(800);
		expect(week?.categories.sunday).toBe(800);
		expect(week?.paidUnits).toBe(800);
		expect(week?.grossCents).toBe(30_000);
	});

	it('uses a statement week once when clock rings cover the same week', () => {
		const history = parseOfficialPayroll(
			JSON.stringify({
				version: 1,
				classification: 'ptf-city-carrier',
				step: 'B',
				extendedOvertimeValidated: false,
				rates: [
					{
						effective: '2026-01-01',
						hourlyCents: 3_000,
						annualSalaryCents: 3_000 * 2_080,
						nightDifferentialCents: 100
					}
				],
				statements: [
					{
						payPeriod: 1,
						year: 2026,
						payDate: '2026-10-23',
						periodStart: '2026-10-03',
						periodEnd: '2026-10-16',
						grossCents: 49_500,
						netCents: 40_000,
						yearToDateGrossCents: 49_500,
						yearToDateNetCents: 40_000,
						weeks: [
							{ index: 1, lines: [{ code: '052', units: 800, cents: 24_000 }] },
							{
								index: 2,
								lines: [
									{ code: '052', units: 800, cents: 24_000 },
									{ code: '076', units: 800, cents: 0 },
									{ code: '072', units: 200, cents: 1_500 },
									{ code: 'FLSA', units: null, cents: 0 }
								]
							}
						]
					}
				]
			})
		);
		expect(history).not.toBeNull();
		if (!history) return;
		const summary = summarizeOfficial(history);
		expect(summary.workingUnits).toBe(1_600);
		expect(summary.sundayUnits).toBe(200);
		expect(summary.crossFootUnits).toBe(800);
		expect(summary.grossCents).toBe(49_500);
		expect(summary.workingUnits).toBe(
			summary.straightUnits + summary.overtimeUnits + summary.penaltyUnits
		);
		const projection = projectEarnings(
			[worked('2026-10-03', '08:00', '16:00'), worked('2026-10-17', '08:00', '16:00')],
			'2026-10-31',
			{ rules: CARRIER_PAY_RULES, rates: history.rates },
			history
		);
		expect(projection.completedWeeks).toBe(3);
		expect(projection.cumulativeGrossCents).toBe(73_500);
		expect(projection.overlapWeeks).toBe(1);
		expect(projection.hourlyMismatches).toBe(0);
		expect(projection.history[0]?.reconciliation?.hourlyDeltaCents).toBe(0);
	});

	it.skipIf(!process.env.PAYROLL_HISTORY_AUDIT_FILE)(
		'checks a private history file only when the audit path is supplied',
		() => {
			const file = process.env.PAYROLL_HISTORY_AUDIT_FILE ?? '';
			const history = parseOfficialPayroll(readFileSync(file, 'utf8'));
			expect(history).not.toBeNull();
			if (!history) return;
			expect(history.extendedOvertimeValidated).toBe(false);
			const summary = summarizeOfficial(history);
			expect(summary.workingUnits).toBe(
				summary.straightUnits + summary.overtimeUnits + summary.penaltyUnits
			);
			const checks: [string, number][] = [
				['PAYROLL_HISTORY_AUDIT_GROSS', summary.grossCents],
				['PAYROLL_HISTORY_AUDIT_NET', summary.netCents],
				['PAYROLL_HISTORY_AUDIT_HOURS', summary.workingUnits],
				['PAYROLL_HISTORY_AUDIT_STRAIGHT', summary.straightUnits],
				['PAYROLL_HISTORY_AUDIT_OVERTIME', summary.overtimeUnits],
				['PAYROLL_HISTORY_AUDIT_PENALTY', summary.penaltyUnits],
				['PAYROLL_HISTORY_AUDIT_SUNDAY', summary.sundayUnits],
				['PAYROLL_HISTORY_AUDIT_NIGHT', summary.nightUnits],
				['PAYROLL_HISTORY_AUDIT_FLSA', summary.flsaCents],
				['PAYROLL_HISTORY_AUDIT_ANNUAL', summary.annualizedGrossCents ?? -1],
				['PAYROLL_HISTORY_AUDIT_ROLLING', summary.rollingEightWeekAnnualCents ?? -1]
			];
			for (const [key, actual] of checks) {
				const expected = process.env[key];
				if (expected) expect(String(actual)).toBe(expected);
			}
		}
	);
});
