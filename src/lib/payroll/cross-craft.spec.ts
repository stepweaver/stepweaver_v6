import { describe, expect, it } from 'vitest';
import { JOURNAL_PROPERTY_NAMES } from '$lib/server/journal/normalize';
import type { NotionFetcher } from '$lib/server/writing/notion';
import { queryNotionDatabase } from '$lib/server/writing/notion';
import { measureShift } from '$lib/server/payroll/shift';
import { settleTimeline, type TimelineRecord } from '$lib/server/payroll/earnings';
import {
	workAssignmentProperties,
	parseTourEntryForm,
	tourEntryCreateBody,
	updateTourCrossCraft
} from '$lib/server/payroll/entry-write';
import {
	CROSS_CRAFT_PROPERTY_NAMES,
	PAYROLL_PROPERTY_NAMES,
	parsePayrollPages
} from '$lib/server/payroll/notion';
import { CARRIER_PAY_RULES, earningsCents, type RateEntry } from '$lib/server/payroll/parameters';
import { presentProjection } from '$lib/server/payroll/present';
import { projectEarnings } from '$lib/server/payroll/project';
import {
	formatPostalHours,
	paidUnitsFromTour,
	remedyCents,
	validateCrossCraftEntry,
	type CrossCraftAssignment
} from './cross-craft';

const RATE = 2_636;
const TODAY = '2026-12-31';

function rates(extra: RateEntry[] = []): RateEntry[] {
	return [{ effective: '2020-01-01', hourlyCents: RATE, nightDifferentialCents: 100 }, ...extra];
}

function schedule(table = rates()) {
	return { rules: CARRIER_PAY_RULES, rates: table };
}

function assignment(patch: Partial<CrossCraftAssignment> = {}): CrossCraftAssignment {
	return {
		enabled: true,
		targetCraft: 'rural',
		scope: 'full',
		partialRuralUnits: null,
		notes: null,
		remedyMultiplierHundredths: 50,
		status: 'unreviewed',
		awardedCents: null,
		paidCents: null,
		paymentDate: null,
		paymentPayPeriod: null,
		...patch
	};
}

function tour(
	date: string,
	start: string,
	end: string,
	crossCraft?: CrossCraftAssignment,
	lunchMinutes = 0
): TimelineRecord {
	return {
		kind: 'shift',
		date,
		start,
		end,
		lunchMinutes,
		lunchStart: null,
		...(crossCraft ? { crossCraft } : {})
	};
}

function settled(records: TimelineRecord[], table = rates()) {
	return settleTimeline(records, TODAY, schedule(table));
}

function onDate(records: TimelineRecord[], date: string, table = rates()) {
	for (const week of settled(records, table)) {
		const day = week.days.find((item) => item.date === date);
		if (day) return { week, day };
	}
	throw new Error(`missing ${date}`);
}

function sameContract(flagged: TimelineRecord[], plain: TimelineRecord[]) {
	const left = settled(flagged);
	const right = settled(plain);
	expect(left.map((week) => week.paidUnits)).toEqual(right.map((week) => week.paidUnits));
	expect(left.map((week) => week.grossCents)).toEqual(right.map((week) => week.grossCents));
	expect(left.map((week) => week.categories)).toEqual(right.map((week) => week.categories));
	return left;
}

const entryBase = {
	date: '2026-11-30',
	beginTour: '08.00',
	endTour: '16.00',
	unpaidLunch: 'no',
	lunchMinutes: '',
	lunchStart: '',
	amazon: undefined as string | undefined,
	miles: '',
	weightLbs: '',
	publishPublic: undefined as string | undefined
};

describe('cross-craft remedy', () => {
	it('uses the payroll half-up rounding for half of base pay', () => {
		expect(remedyCents(0, RATE, 50)).toBe(0);
		expect(remedyCents(200, RATE, 50)).toBe(2_636);
		expect(remedyCents(600, RATE, 50)).toBe(7_908);
		expect(remedyCents(800, RATE, 50)).toBe(10_544);
		expect(remedyCents(1_000, RATE, 50)).toBe(13_180);
		expect(remedyCents(200, RATE, 50)).toBe(
			earningsCents(200, RATE, { numerator: 1, denominator: 2 })
		);
	});

	it('keeps a normal city-only shift at zero remedy', () => {
		const { week, day } = onDate([tour('2026-11-30', '08:00', '16:00')], '2026-11-30');
		expect(day.crossCraft).toBeUndefined();
		expect(week.paidUnits).toBe(800);
		expect(week.grossCents).toBe(earningsCents(800, RATE, { numerator: 1, denominator: 1 }));
		expect(remedyCents(0, RATE, 50)).toBe(0);
	});

	it('prices two rural hours inside a ten-hour shift without adding those hours again', () => {
		const flagged = [
			tour('2026-11-30', '08:00', '18:00', assignment({ scope: 'partial', partialRuralUnits: 200 }))
		];
		const plain = [tour('2026-11-30', '08:00', '18:00')];
		sameContract(flagged, plain);
		const { day } = onDate(flagged, '2026-11-30');
		expect(day.paidUnits).toBe(1_000);
		expect(day.categories.overtime).toBe(200);
		expect(day.crossCraft?.ruralUnits).toBe(200);
		expect(day.crossCraft?.lines[0]?.cityUnits).toBe(800);
		expect(day.crossCraft?.estimatedCents).toBe(2_636);
		expect(day.grossCents).not.toBe((day.grossCents ?? 0) + 2_636);
	});

	it('derives an entire eight-hour rural shift from paid work', () => {
		const flagged = [tour('2026-11-29', '08:00', '16:00', assignment())];
		sameContract(flagged, [tour('2026-11-29', '08:00', '16:00')]);
		const { day } = onDate(flagged, '2026-11-29');
		expect(day.crossCraft?.ruralUnits).toBe(800);
		expect(day.crossCraft?.estimatedCents).toBe(10_544);
	});

	it('derives an entire ten-hour rural shift from paid work', () => {
		const flagged = [tour('2026-11-30', '08:00', '18:00', assignment())];
		const weeks = sameContract(flagged, [tour('2026-11-30', '08:00', '18:00')]);
		expect(weeks[0]?.categories.overtime).toBe(200);
		expect(weeks[0]?.categories.penalty).toBe(0);
		const { day } = onDate(flagged, '2026-11-30');
		expect(day.paidUnits).toBe(1_000);
		expect(day.crossCraft?.ruralUnits).toBe(1_000);
		expect(day.crossCraft?.estimatedCents).toBe(13_180);
	});

	it('treats rural work before city work as the same remedy', () => {
		const flagged = [
			tour('2026-11-30', '08:00', '10:00', assignment()),
			tour('2026-11-30', '10:00', '18:00')
		];
		sameContract(flagged, [
			tour('2026-11-30', '08:00', '10:00'),
			tour('2026-11-30', '10:00', '18:00')
		]);
		const { day } = onDate(flagged, '2026-11-30');
		expect(day.paidUnits).toBe(1_000);
		expect(day.crossCraft?.ruralUnits).toBe(200);
		expect(day.crossCraft?.estimatedCents).toBe(2_636);
	});

	it('treats city work before rural work as the same remedy', () => {
		const flagged = [
			tour('2026-11-30', '08:00', '16:00'),
			tour('2026-11-30', '16:00', '18:00', assignment())
		];
		const sixThenCity = [
			tour('2026-11-30', '08:00', '14:00', assignment()),
			tour('2026-11-30', '14:00', '16:00')
		];
		const { day } = onDate(flagged, '2026-11-30');
		expect(day.paidUnits).toBe(1_000);
		expect(day.crossCraft?.estimatedCents).toBe(2_636);
		const six = onDate(sixThenCity, '2026-11-30');
		expect(six.day.paidUnits).toBe(800);
		expect(six.day.crossCraft?.ruralUnits).toBe(600);
		expect(six.day.crossCraft?.lines[0]?.cityUnits).toBe(0);
		expect(six.day.crossCraft?.estimatedCents).toBe(7_908);
		expect(six.week.paidUnits).toBe(800);
	});

	it('allows a rural assignment on a weekday', () => {
		const { day } = onDate(
			[
				tour(
					'2026-12-02',
					'08:00',
					'16:00',
					assignment({ scope: 'partial', partialRuralUnits: 200 })
				)
			],
			'2026-12-02'
		);
		expect(day.crossCraft?.ruralUnits).toBe(200);
		expect(day.crossCraft?.estimatedCents).toBe(2_636);
	});

	it('allows a rural assignment on Sunday', () => {
		const { day } = onDate([tour('2026-11-29', '08:00', '16:00', assignment())], '2026-11-29');
		expect(day.categories.sunday).toBe(800);
		expect(day.crossCraft?.ruralUnits).toBe(800);
	});

	it('keeps Sunday premium out of the remedy', () => {
		const flagged = [tour('2026-11-29', '08:00', '16:00', assignment())];
		const weeks = sameContract(flagged, [tour('2026-11-29', '08:00', '16:00')]);
		expect(weeks[0]?.categories.sunday).toBe(800);
		const { day } = onDate(flagged, '2026-11-29');
		expect(day.crossCraft?.estimatedCents).toBe(10_544);
		expect(day.grossCents).not.toBe((day.grossCents ?? 0) + 10_544);
	});

	it('does not duplicate rural hours inside daily overtime', () => {
		const flagged = [
			tour('2026-11-30', '08:00', '18:00', assignment({ scope: 'partial', partialRuralUnits: 200 }))
		];
		const weeks = sameContract(flagged, [tour('2026-11-30', '08:00', '18:00')]);
		expect(weeks[0]?.paidUnits).toBe(1_000);
		expect(weeks[0]?.categories.straight).toBe(800);
		expect(weeks[0]?.categories.overtime).toBe(200);
	});

	it('does not duplicate rural hours inside weekly overtime', () => {
		const days = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'];
		const flagged = [
			...days.map((date) => tour(date, '08:00', '18:00')),
			tour('2026-12-04', '08:00', '16:00', assignment({ scope: 'partial', partialRuralUnits: 200 }))
		];
		const plain = [
			...days.map((date) => tour(date, '08:00', '18:00')),
			tour('2026-12-04', '08:00', '16:00')
		];
		const weeks = sameContract(flagged, plain);
		expect(weeks[0]?.paidUnits).toBe(4_800);
		const friday = onDate(flagged, '2026-12-04');
		expect(friday.day.crossCraft?.ruralUnits).toBe(200);
		expect(friday.week.categories.overtime).toBe(weeks[0]?.categories.overtime);
	});

	it('keeps the December penalty exclusion and still prices rural hours at base', () => {
		const flagged = [tour('2026-12-07', '08:00', '19:00', assignment())];
		const weeks = sameContract(flagged, [tour('2026-12-07', '08:00', '19:00')]);
		expect(weeks[0]?.categories.penalty).toBe(0);
		expect(weeks[0]?.categories.overtime).toBe(300);
		const { day } = onDate(flagged, '2026-12-07');
		expect(day.crossCraft?.ruralUnits).toBe(1_100);
		expect(day.crossCraft?.estimatedCents).toBe(remedyCents(1_100, RATE, 50));
	});

	it('excludes an unpaid break from full-shift rural hours', () => {
		const measured = measureShift(
			{ date: '2026-11-30', start: '08:00', end: '16:30', lunchMinutes: 30, lunchStart: null },
			CARRIER_PAY_RULES[1]
		);
		expect(measured.paidUnits).toBe(800);
		expect(paidUnitsFromTour('08:00', '16:30', true, '30')).toBe(800);
		const { day } = onDate([tour('2026-11-30', '08:00', '16:30', assignment(), 30)], '2026-11-30');
		expect(day.paidUnits).toBe(800);
		expect(day.crossCraft?.ruralUnits).toBe(800);
		expect(day.crossCraft?.estimatedCents).toBe(10_544);
	});

	it('accepts fractional postal rural hours', () => {
		expect(paidUnitsFromTour('10.02', '15.71', false, '')).toBe(569);
		const parsed = validateCrossCraftEntry(
			{
				enabled: true,
				scope: 'partial',
				ruralHours: '2.25',
				notes: '',
				multiplier: '',
				status: '',
				awarded: '',
				paid: '',
				paymentDate: '',
				paymentPayPeriod: ''
			},
			1_000
		);
		expect(parsed.ok).toBe(true);
		if (!parsed.ok || !parsed.assignment) return;
		expect(parsed.assignment.partialRuralUnits).toBe(225);
		const { day } = onDate([tour('2026-11-30', '08:00', '18:00', parsed.assignment)], '2026-11-30');
		expect(day.crossCraft?.ruralUnits).toBe(225);
		expect(day.crossCraft?.estimatedCents).toBe(remedyCents(225, RATE, 50));
		expect(formatPostalHours(225)).toBe('2.25');
	});

	it('rejects negative rural hours instead of clamping them', () => {
		const parsed = validateCrossCraftEntry(
			{
				enabled: true,
				scope: 'partial',
				ruralHours: '-1',
				notes: '',
				multiplier: '0.50',
				status: 'unreviewed',
				awarded: '',
				paid: '',
				paymentDate: '',
				paymentPayPeriod: ''
			},
			800
		);
		expect(parsed.ok).toBe(false);
		if (parsed.ok) return;
		expect(parsed.error).toBe('Rural hours cannot be negative.');
		const form = parseTourEntryForm({
			...entryBase,
			crossCraft: 'on',
			crossCraftScope: 'partial',
			crossCraftRuralHours: '-2'
		});
		expect(form.ok).toBe(false);
	});

	it('rejects rural hours that exceed paid work hours', () => {
		const form = parseTourEntryForm({
			...entryBase,
			crossCraft: 'on',
			crossCraftScope: 'partial',
			crossCraftRuralHours: '11.00'
		});
		expect(form.ok).toBe(false);
		if (form.ok) return;
		expect(form.error).toBe('Rural hours cannot exceed paid work hours.');
	});

	it('recalculates a full shift when paid hours change and does not store a snapshot', () => {
		const stored = assignment();
		const eight = onDate([tour('2026-11-30', '08:00', '16:00', stored)], '2026-11-30');
		const ten = onDate([tour('2026-11-30', '08:00', '18:00', stored)], '2026-11-30');
		expect(eight.day.crossCraft?.ruralUnits).toBe(800);
		expect(eight.day.crossCraft?.estimatedCents).toBe(10_544);
		expect(ten.day.crossCraft?.ruralUnits).toBe(1_000);
		expect(ten.day.crossCraft?.estimatedCents).toBe(13_180);
		expect(stored.partialRuralUnits).toBeNull();
	});

	it('uses the historical regular hourly rate rather than the premium basis', () => {
		const table = rates([
			{
				effective: '2026-06-01',
				hourlyCents: 3_000,
				baseHourlyCents: 2_800,
				nightDifferentialCents: 110
			}
		]);
		const may = onDate(
			[
				tour(
					'2026-05-04',
					'08:00',
					'16:00',
					assignment({ scope: 'partial', partialRuralUnits: 200 })
				)
			],
			'2026-05-04',
			table
		);
		const june = onDate(
			[
				tour(
					'2026-06-01',
					'08:00',
					'16:00',
					assignment({ scope: 'partial', partialRuralUnits: 200 })
				)
			],
			'2026-06-01',
			table
		);
		expect(may.day.crossCraft?.estimatedCents).toBe(2_636);
		expect(may.day.crossCraft?.lines[0]?.baseHourlyCents).toBe(2_636);
		expect(june.day.crossCraft?.estimatedCents).toBe(3_000);
		expect(june.day.crossCraft?.lines[0]?.baseHourlyCents).toBe(3_000);
	});

	it('reads an existing row that has no cross-craft data', () => {
		const parsed = parsePayrollPages([
			{
				id: 'page-1',
				properties: {
					Date: { date: { start: '2026-10-07' } },
					'Start Time': { rich_text: [{ plain_text: '08:00' }] },
					'End Time': { rich_text: [{ plain_text: '16:00' }] },
					'Lunch Minutes': { number: 0 }
				}
			}
		]);
		expect(parsed.records[0]).not.toHaveProperty('crossCraft');
		const { day } = onDate([tour('2026-10-07', '08:00', '16:00')], '2026-10-07');
		expect(day.crossCraft).toBeUndefined();
		expect(PAYROLL_PROPERTY_NAMES).not.toContain('Cross Craft');
		expect(JOURNAL_PROPERTY_NAMES).not.toContain('Cross Craft');
		for (const name of CROSS_CRAFT_PROPERTY_NAMES) {
			expect(PAYROLL_PROPERTY_NAMES).not.toContain(name);
			expect(JOURNAL_PROPERTY_NAMES).not.toContain(name);
		}
	});

	it('drops the remedy when a previously enabled flag is turned off', () => {
		const enabled = onDate([tour('2026-11-30', '08:00', '16:00', assignment())], '2026-11-30');
		expect(enabled.day.crossCraft?.estimatedCents).toBe(10_544);
		const disabled = onDate([tour('2026-11-30', '08:00', '16:00')], '2026-11-30');
		expect(disabled.day.crossCraft).toBeUndefined();
		expect(disabled.week.grossCents).toBe(enabled.week.grossCents);
		const cleared = parsePayrollPages([
			{
				properties: {
					Date: { date: { start: '2026-11-30' } },
					'Start Time': { rich_text: [{ plain_text: '08:00' }] },
					'End Time': { rich_text: [{ plain_text: '16:00' }] },
					'Lunch Minutes': { number: 0 },
					'Cross Craft': { checkbox: false },
					'Cross Craft Rural Hours': { number: 8 }
				}
			}
		]);
		expect(cleared.records[0]).not.toHaveProperty('crossCraft');
	});

	it('replaces the estimate with recorded awarded compensation', () => {
		const { week, day } = onDate(
			[
				tour('2026-11-30', '08:00', '16:00', assignment({ status: 'awarded', awardedCents: 8_000 }))
			],
			'2026-11-30'
		);
		expect(day.crossCraft?.estimatedCents).toBe(10_544);
		expect(day.crossCraft?.potentialCents).toBe(8_000);
		expect(day.crossCraft?.awardedCents).toBe(8_000);
		expect(day.crossCraft?.pendingCents).toBe(0);
		const records = [
			tour('2026-11-30', '08:00', '16:00', assignment({ status: 'awarded', awardedCents: 8_000 }))
		];
		const view = presentProjection(
			projectEarnings(records, TODAY, schedule()),
			'2026-11-28',
			records
		);
		expect(view.weeklyDashboard.payPeriodCrossCraft?.potential).toBe('$80.00');
		expect(view.weeklyDashboard.payPeriodCrossCraft?.contractualGross).toBe('$210.88');
		expect(view.weeklyDashboard.payPeriodCrossCraft?.potentialGross).toBe('$290.88');
		expect(week.grossCents).toBe(21_088);
	});

	it('does not add a paid remedy to potential gross a second time', () => {
		const record = tour(
			'2026-11-30',
			'08:00',
			'16:00',
			assignment({
				status: 'paid',
				awardedCents: 8_000,
				paidCents: 8_000,
				paymentDate: '2026-12-18'
			})
		);
		const { week, day } = onDate([record], '2026-11-30');
		expect(day.crossCraft?.potentialCents).toBe(0);
		expect(day.crossCraft?.paidCents).toBe(8_000);
		expect(day.crossCraft?.awardedCents).toBe(0);
		expect(day.crossCraft?.lines[0]?.paymentDate).toBe('2026-12-18');
		const view = presentProjection(projectEarnings([record], TODAY, schedule()), '2026-11-28', [
			record
		]);
		expect(view.weeklyDashboard.payPeriodCrossCraft?.paid).toBe('$80.00');
		expect(view.weeklyDashboard.payPeriodCrossCraft?.potential).toBe('$0.00');
		expect(view.weeklyDashboard.payPeriodCrossCraft?.potentialGross).toBe('$210.88');
		expect(view.weeklyDashboard.payPeriodCrossCraft?.potentialGross).toBe(
			view.weeklyDashboard.payPeriodGross
		);
		expect(week.grossCents).toBe(21_088);
	});

	it('excludes a denied grievance from outstanding compensation', () => {
		const { day } = onDate(
			[
				tour(
					'2026-11-30',
					'08:00',
					'16:00',
					assignment({ status: 'denied', notes: 'Route coverage' })
				)
			],
			'2026-11-30'
		);
		expect(day.crossCraft?.occurrences).toBe(1);
		expect(day.crossCraft?.ruralUnits).toBe(800);
		expect(day.crossCraft?.estimatedCents).toBe(10_544);
		expect(day.crossCraft?.potentialCents).toBe(0);
		expect(day.crossCraft?.pendingCents).toBe(0);
		expect(day.crossCraft?.awardedCents).toBe(0);
		expect(day.crossCraft?.paidCents).toBe(0);
		expect(day.crossCraft?.lines[0]?.notes).toBe('Route coverage');
	});
});

describe('cross-craft persistence', () => {
	it('stores the work classification and rural facts without grievance metadata', () => {
		const city = parseTourEntryForm(entryBase);
		const mixed = parseTourEntryForm({
			...entryBase,
			crossCraft: 'on',
			crossCraftScope: 'partial',
			crossCraftRuralHours: '2.25'
		});
		if (!city.ok || !mixed.ok) throw new Error('Expected valid tours');
		const parent = { databaseId: 'db', dataSourceId: 'source-1' };
		const cityProperties = tourEntryCreateBody(parent, city.draft).properties;
		const mixedProperties = tourEntryCreateBody(parent, mixed.draft).properties;
		expect(Object.keys(cityProperties).filter((key) => key.startsWith('Cross Craft'))).toEqual([]);
		expect(Object.keys(mixedProperties).filter((key) => key.startsWith('Cross Craft'))).toEqual([
			'Cross Craft',
			'Cross Craft Scope',
			'Cross Craft Rural Hours'
		]);
		expect(mixedProperties['Cross Craft Rural Hours']).toEqual({ number: 2.25 });
		expect(cityProperties['Work Performed']).toEqual({ select: { name: 'City' } });
		expect(mixedProperties['Work Performed']).toEqual({ select: { name: 'Both' } });
	});

	it('round-trips a full shift without storing rural hours', () => {
		const parsed = parseTourEntryForm({
			...entryBase,
			date: '2026-11-29',
			crossCraft: 'on',
			crossCraftScope: 'full'
		});
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.draft.crossCraft?.partialRuralUnits).toBeNull();
		const body = tourEntryCreateBody({ databaseId: 'db', dataSourceId: 'source-1' }, parsed.draft);
		const properties = body.properties as Record<string, unknown>;
		expect(properties).not.toHaveProperty('Cross Craft Rural Hours');
		expect(properties['Work Performed']).toEqual({ select: { name: 'Rural' } });
		const read = parsePayrollPages([
			{
				id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
				properties: readProperties(properties)
			}
		]);
		const shift = read.records[0];
		expect(shift?.kind).toBe('shift');
		if (!shift || shift.kind !== 'shift') return;
		expect(shift.crossCraft?.scope).toBe('full');
		expect(shift.crossCraft?.partialRuralUnits).toBeNull();
		expect(shift.crossCraft?.notes).toBeNull();
		expect(shift.crossCraft?.remedyMultiplierHundredths).toBe(50);
		expect(Object.keys(properties).filter((key) => key.startsWith('Cross Craft'))).toEqual([
			'Cross Craft',
			'Cross Craft Scope'
		]);
		const stale = parsePayrollPages([
			{
				properties: {
					...readProperties(properties),
					'Cross Craft Rural Hours': { number: 2 }
				}
			}
		]);
		const staleShift = stale.records[0];
		if (!staleShift || staleShift.kind !== 'shift') return;
		const { day } = onDate(
			[
				{
					...staleShift,
					start: '08:00',
					end: '16:00',
					lunchMinutes: 0,
					lunchStart: null
				}
			],
			'2026-11-29'
		);
		expect(day.crossCraft?.ruralUnits).toBe(800);
	});

	it('rejects an update that exceeds paid hours and refuses a page outside the log', async () => {
		const calls: string[] = [];
		const fetcher: NotionFetcher = async (url, init) => {
			calls.push(init?.method ?? 'GET');
			if (url.includes('/databases/')) {
				return Response.json({ data_sources: [{ id: 'source-1' }] });
			}
			if ((init?.method ?? 'GET') === 'GET') {
				return Response.json({
					id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
					parent: { type: 'data_source_id', data_source_id: 'source-1' },
					properties: {
						Date: { date: { start: '2026-11-30' } },
						'Start Time': { rich_text: [{ plain_text: '08:00' }] },
						'End Time': { rich_text: [{ plain_text: '16:00' }] },
						'Lunch Minutes': { number: 0 }
					}
				});
			}
			return Response.json({ id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' });
		};
		const rejected = await updateTourCrossCraft({
			fetcher,
			apiKey: 'secret',
			databaseId: 'db',
			fields: {
				pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
				crossCraft: 'on',
				crossCraftScope: 'partial',
				crossCraftRuralHours: '10.00'
			}
		});
		expect(rejected.ok).toBe(false);
		expect(calls).not.toContain('PATCH');
		const outside = await updateTourCrossCraft({
			fetcher: async (url, init) => {
				if ((init?.method ?? 'GET') === 'PATCH') throw new Error('patched');
				if (url.includes('/databases/')) {
					return Response.json({ data_sources: [{ id: 'source-1' }] });
				}
				return Response.json({
					parent: { type: 'database_id', database_id: 'other-db' },
					properties: {
						Date: { date: { start: '2026-11-30' } }
					}
				});
			},
			apiKey: 'secret',
			databaseId: 'db',
			fields: {
				pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
				crossCraft: 'on',
				crossCraftScope: 'full'
			}
		});
		expect(outside.ok).toBe(false);
		const patch = workAssignmentProperties(assignment(), 'patch');
		expect(patch['Cross Craft Rural Hours']).toEqual({ number: null });
		expect(patch).not.toHaveProperty('Start Time');
		expect(patch).not.toHaveProperty('Cross Craft Status');
		expect(patch).not.toHaveProperty('Cross Craft Paid');
		expect(patch).not.toHaveProperty('Cross Craft Multiplier');
	});

	it('loads when cross-craft columns are absent and reads them when present', async () => {
		const required = {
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
		};
		const absent: NotionFetcher = async (url) => {
			if (!url.includes('/query')) {
				return Response.json({
					data_sources: [{ id: 'journal-source' }],
					properties: required
				});
			}
			expect(url).not.toContain('filter_properties=cc');
			return Response.json({ results: [] });
		};
		await queryNotionDatabase(absent, 'secret', 'db', {
			filterFor: () => ({ property: 'Date', date: { is_not_empty: true } }),
			propertyNames: PAYROLL_PROPERTY_NAMES,
			optionalPropertyNames: CROSS_CRAFT_PROPERTY_NAMES
		});
		const present: NotionFetcher = async (url) => {
			if (!url.includes('/query')) {
				return Response.json({
					data_sources: [{ id: 'journal-source' }],
					properties: { ...required, 'Cross Craft': { id: 'cc', type: 'checkbox' } }
				});
			}
			expect(url).toContain('filter_properties=cc');
			return Response.json({
				results: [
					{
						id: 'page-cc',
						properties: {
							Date: { date: { start: '2026-11-30' } },
							'Start Time': { rich_text: [{ plain_text: '08.00' }] },
							'End Time': { rich_text: [{ plain_text: '16.00' }] },
							'Lunch Minutes': { number: 0 },
							'Cross Craft': { checkbox: true },
							'Cross Craft Scope': { rich_text: [{ plain_text: 'partial' }] },
							'Cross Craft Rural Hours': { number: 2 },
							'Cross Craft Multiplier': { number: 0.5 },
							'Cross Craft Status': { rich_text: [{ plain_text: 'pending' }] }
						}
					}
				]
			});
		};
		const pages = await queryNotionDatabase(present, 'secret', 'db', {
			filterFor: () => ({ property: 'Date', date: { is_not_empty: true } }),
			propertyNames: PAYROLL_PROPERTY_NAMES,
			optionalPropertyNames: CROSS_CRAFT_PROPERTY_NAMES
		});
		const parsed = parsePayrollPages(pages);
		const shift = parsed.records[0];
		expect(shift?.kind).toBe('shift');
		if (!shift || shift.kind !== 'shift') return;
		expect(shift.crossCraft?.scope).toBe('partial');
		expect(shift.crossCraft?.partialRuralUnits).toBe(200);
		expect(shift.crossCraft?.status).toBe('pending');
	});
});

function readProperties(properties: Record<string, unknown>): Record<string, unknown> {
	const read: Record<string, unknown> = {};
	for (const [name, property] of Object.entries(properties)) {
		if (!property || typeof property !== 'object') {
			read[name] = property;
			continue;
		}
		const rich = (property as { rich_text?: { text?: { content?: string } }[] }).rich_text;
		if (Array.isArray(rich)) {
			read[name] = {
				rich_text: rich.map((part) => ({ plain_text: part.text?.content ?? '' }))
			};
			continue;
		}
		read[name] = property;
	}
	return read;
}
