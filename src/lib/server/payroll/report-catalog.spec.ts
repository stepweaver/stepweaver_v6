import { describe, expect, it } from 'vitest';
import { buildShiftReport, formatReportText, serializeShiftReport } from '$lib/payroll/report';
import { serviceWeekEnd, serviceWeekStart } from './clock';
import { settleTimeline, type TimelineRecord } from './earnings';
import { CARRIER_PAY_RULES } from './parameters';
import { buildReportCatalog } from './report-catalog';
import { assignmentFromStored } from '$lib/payroll/cross-craft';
import { buildShiftShare } from '$lib/payroll/shift-share';

const SCHEDULE = {
	rules: CARRIER_PAY_RULES,
	rates: [{ effective: '2026-01-01', hourlyCents: 3_150, nightDifferentialCents: 130 }]
};

function shift(
	date: string,
	start: string | null,
	end: string | null,
	lunchMinutes: number | null = 0,
	lunchStart: string | null = null
): Extract<TimelineRecord, { kind: 'shift' }> {
	return { kind: 'shift', date, start, end, lunchMinutes, lunchStart };
}

function catalogFor(records: TimelineRecord[], today = '2026-11-28') {
	const settled = settleTimeline(records, today, SCHEDULE);
	return { settled, catalog: buildReportCatalog(records, settled) };
}

function classifiedUnits(day: {
	classification: {
		regularUnits: number;
		overtimeUnits: number;
		penaltyUnits: number;
		extendedUnits: number;
	} | null;
}): number {
	const row = day.classification;
	if (!row) return 0;
	return row.regularUnits + row.overtimeUnits + row.penaltyUnits + row.extendedUnits;
}

describe('simple shift sharing', () => {
	it('reports full rural paid hours even without notes or grievance compensation', () => {
		const date = '2026-11-16';
		const record = {
			...shift(date, '08:00', '16:30', 30, '12:00'),
			crossCraft: assignmentFromStored({
				target: 'rural',
				scope: 'full',
				ruralHours: null,
				notes: null,
				multiplier: null,
				status: 'paid',
				awarded: 100,
				paid: 100,
				paymentDate: null,
				paymentPayPeriod: null
			})
		};
		const { catalog } = catalogFor([record]);
		const result = buildShiftShare({
			catalog,
			profile: { displayName: '', position: '', station: '' },
			activity: [],
			discrepancies: [],
			scope: { kind: 'shift', date },
			includeNotes: true
		});
		expect(result?.text).toBe(
			[
				'Employee Shift Report',
				'',
				'Date: 2026-11-16',
				'Hours worked: 8.00 hours (8h 00m)',
				'Begin tour: 8.00',
				'End tour: 16.50',
				'Unpaid break: 0.50 hours (0h 30m)',
				'Out to lunch: 12.00',
				'Cross Craft: Yes — Rural',
				'Work performed: Rural',
				'Rural hours: 8.00 hours (8h 00m)',
				'City hours: 0.00 hours (0h 00m)',
				'',
				'via stepweaver.dev'
			].join('\n')
		);
		expect(result?.text).toContain('Cross Craft: Yes — Rural');
		expect(result?.text).toContain('Rural hours: 8.00 hours');
		expect(result?.text).not.toContain('Notes:');
		expect(result?.text).not.toContain('/payroll');
		expect(result?.text).not.toContain('100');
		expect(result?.filename).toBe('shift-report-2026-11-16.txt');
	});
});

describe('report catalog uses the payroll engine', () => {
	it('matches a single shift, including the unpaid break', () => {
		const records = [shift('2026-11-16', '08:00', '16:30', 30, '12:00')];
		const { settled, catalog } = catalogFor(records);
		const day = catalog.days.find((item) => item.date === '2026-11-16');
		const engine = settled.flatMap((week) => week.days).find((item) => item.date === '2026-11-16');
		expect(day?.shifts[0]).toMatchObject({
			beginTour: '8.00',
			outToLunch: '12.00',
			inFromLunch: null,
			endTour: '16.50',
			elapsedUnits: 850,
			unpaidBreakUnits: 50,
			netUnits: 800
		});
		expect(day?.classification).toEqual({
			regularUnits: engine?.categories.straight,
			overtimeUnits: engine?.categories.overtime,
			penaltyUnits: engine?.categories.penalty,
			extendedUnits: engine?.categories.extended
		});
		expect(classifiedUnits(day!)).toBe(800);
		expect(day?.weeklyCumulativeUnits).toBe(800);
	});

	it('lists several tours on one day without classifying overtime twice', () => {
		const records = [
			shift('2026-11-16', '08:00', '12:00', 0, null),
			shift('2026-11-16', '13:00', '17:00', 0, null)
		];
		const { settled, catalog } = catalogFor(records);
		const day = catalog.days.find((item) => item.date === '2026-11-16');
		const engine = settled.flatMap((week) => week.days).find((item) => item.date === '2026-11-16');
		expect(day?.shifts).toHaveLength(2);
		expect(day?.classification?.regularUnits).toBe(engine?.categories.straight);
		expect(day?.classification?.overtimeUnits).toBe(engine?.categories.overtime);
		expect(classifiedUnits(day!)).toBe(800);
		expect((day?.shifts[0]?.netUnits ?? 0) + (day?.shifts[1]?.netUnits ?? 0)).toBe(800);
	});

	it('keeps a missing end tour blank and does not classify the day', () => {
		const { catalog } = catalogFor([
			shift('2026-11-16', '08:00', null, 0, null),
			{
				...shift('2026-11-16', '08:00', null, 0, null),
				pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
				reconciledCents: 25_000
			}
		]);
		const day = catalog.days.find((item) => item.date === '2026-11-16');
		expect(day?.hoursSource).toBe('unavailable');
		expect(day?.shifts.every((item) => item.endTour === null)).toBe(true);
		expect(day?.classification).toBeNull();
		const json = JSON.stringify(catalog);
		expect(json).not.toContain('aaaaaaaa-bbbb');
		expect(json).not.toContain('reconciledCents');
		expect(json).not.toContain('hourlyCents');
		expect(json).not.toContain('$');
		expect(json).not.toContain('pageId');
	});

	it('classifies an overnight tour with the engine', () => {
		const records = [shift('2026-11-17', '22:00', '06:30', 0, null)];
		const { settled, catalog } = catalogFor(records);
		const day = catalog.days.find((item) => item.date === '2026-11-17');
		const engine = settled.flatMap((week) => week.days).find((item) => item.date === '2026-11-17');
		expect(day?.shifts[0]?.elapsedUnits).toBe(850);
		expect(day?.shifts[0]?.netUnits).toBe(850);
		expect(day?.classification?.regularUnits).toBe(engine?.categories.straight);
		expect(day?.classification?.overtimeUnits).toBe(engine?.categories.overtime);
		expect(classifiedUnits(day!)).toBe(850);
	});

	it('resets weekly cumulative hours on the service-week boundary', () => {
		const friday = '2026-11-20';
		const saturday = '2026-11-21';
		const { catalog } = catalogFor([
			shift(friday, '08:00', '16:00', 0, null),
			shift(saturday, '08:00', '16:00', 0, null)
		]);
		const first = catalog.days.find((day) => day.date === friday);
		const next = catalog.days.find((day) => day.date === saturday);
		expect(serviceWeekStart(friday)).not.toBe(serviceWeekStart(saturday));
		expect(first?.weeklyCumulativeUnits).toBe(800);
		expect(next?.weeklyCumulativeUnits).toBe(800);
		expect(first?.weekEnd).toBe(serviceWeekEnd(serviceWeekStart(friday)));
	});

	it('sums engine weeks for a pay period and does not reclassify across the boundary', () => {
		const records: TimelineRecord[] = [];
		for (const start of ['2026-11-14', '2026-11-21']) {
			for (let offset = 0; offset < 5; offset += 1) {
				const date = new Date(Date.parse(`${start}T00:00:00Z`) + offset * 86_400_000)
					.toISOString()
					.slice(0, 10);
				records.push(shift(date, '08:00', '16:00', 0, null));
			}
		}
		const { settled, catalog } = catalogFor(records);
		const report = buildShiftReport({
			catalog,
			profile: { displayName: '', position: '', station: '' },
			activity: [],
			discrepancies: [],
			options: {
				includeIdentity: false,
				includeStation: false,
				includeRoutes: false,
				includeClockRings: true,
				includeHours: true,
				includeWeeklyCumulative: true,
				includeGeneralNotes: false,
				includeActivity: false,
				includeDiscrepancies: false,
				includeSupervisorNames: false
			},
			scope: { kind: 'period', start: '2026-11-14', end: '2026-11-27', label: 'Pay period' },
			generatedAt: '2026-12-10T15:00:00.000Z'
		});
		const engineRegular = settled.reduce((sum, week) => sum + week.categories.straight, 0);
		const engineOvertime = settled.reduce((sum, week) => sum + week.categories.overtime, 0);
		const enginePenalty = settled.reduce((sum, week) => sum + week.categories.penalty, 0);
		expect(report?.summary.regular?.decimal).toBe(
			`${engineRegular / 100}.00`.replace(/^(\d)\./, '0$1.')
		);
		expect(engineRegular).toBe(8000);
		expect(engineOvertime).toBe(0);
		expect(enginePenalty).toBe(0);
		expect(report?.summary.overtime?.decimal).toBe('0.00');
		expect(report?.summary.penalty?.decimal).toBe('0.00');
		expect(report?.days).toHaveLength(10);
		const payload = serializeShiftReport(report!);
		expect(payload).not.toContain('hourlyCents');
		expect(payload).not.toContain('$');
	});

	it('documents December penalty exclusion instead of inventing penalty hours', () => {
		const november = catalogFor([shift('2026-11-16', '08:00', '19:00', 0, null)]);
		const december = catalogFor([shift('2026-12-14', '08:00', '19:00', 0, null)]);
		const novemberDay = november.catalog.days.find((day) => day.date === '2026-11-16');
		const decemberDay = december.catalog.days.find((day) => day.date === '2026-12-14');
		expect(novemberDay?.classification?.penaltyUnits).toBeGreaterThan(0);
		expect(decemberDay?.classification?.penaltyUnits).toBe(0);
		expect(decemberDay?.classification?.overtimeUnits).toBeGreaterThan(
			novemberDay?.classification?.overtimeUnits ?? 0
		);
		expect(classifiedUnits(novemberDay!)).toBe(1100);
		expect(classifiedUnits(decemberDay!)).toBe(1100);
		const report = buildShiftReport({
			catalog: december.catalog,
			profile: { displayName: '', position: '', station: '' },
			activity: [],
			discrepancies: [],
			options: {
				includeIdentity: false,
				includeStation: false,
				includeRoutes: false,
				includeClockRings: true,
				includeHours: true,
				includeWeeklyCumulative: true,
				includeGeneralNotes: false,
				includeActivity: false,
				includeDiscrepancies: false,
				includeSupervisorNames: false
			},
			scope: { kind: 'shift', date: '2026-12-14' },
			generatedAt: '2026-12-14T20:00:00.000Z'
		});
		expect(formatReportText(report!)).toContain('does not classify penalty overtime');
		expect(december.catalog.weeks.some((week) => week.decemberPenaltyExcluded)).toBe(true);
	});
});
