import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { discrepancyDifference, parseReportHours } from './documentation';
import { buildShiftShare } from './shift-share';
import {
	REPORT_DISCLAIMER,
	attachRouteLabels,
	buildShiftReport,
	formatHoursPair,
	formatReportText,
	reportDocumentOutline,
	reportPreviewLayout,
	serializeShiftReport,
	shareMethod,
	type ReportCatalog,
	type ShiftReport
} from './report';

const generatedAt = '2026-12-10T15:00:00.000Z';

function catalog(): ReportCatalog {
	return {
		days: [
			{
				date: '2026-11-16',
				weekStart: '2026-11-14',
				weekEnd: '2026-11-20',
				payPeriodYear: 2026,
				payPeriod: 24,
				payPeriodWeek: 1,
				routeLabel: null,
				hoursSource: 'clock-rings',
				shifts: [
					{
						source: 'personally-recorded',
						beginTour: '8.00',
						outToLunch: '12.00',
						inFromLunch: null,
						endTour: '16.50',
						additionalRings: [],
						elapsedUnits: 850,
						unpaidBreakUnits: 50,
						netUnits: 800,
						incomplete: false,
						reasons: [],
						note: 'Kept the relay case.'
					}
				],
				classification: {
					regularUnits: 800,
					overtimeUnits: 0,
					penaltyUnits: 0,
					extendedUnits: 0
				},
				netUnits: 800,
				weeklyCumulativeUnits: 800,
				dailyCumulativeUnits: 800
			},
			{
				date: '2026-11-17',
				weekStart: '2026-11-14',
				weekEnd: '2026-11-20',
				payPeriodYear: 2026,
				payPeriod: 24,
				payPeriodWeek: 1,
				routeLabel: null,
				hoursSource: 'unavailable',
				shifts: [
					{
						source: 'personally-recorded',
						beginTour: '8.00',
						outToLunch: null,
						inFromLunch: null,
						endTour: null,
						additionalRings: [],
						elapsedUnits: null,
						unpaidBreakUnits: null,
						netUnits: null,
						incomplete: true,
						reasons: ['missing-end'],
						note: null
					}
				],
				classification: null,
				netUnits: null,
				weeklyCumulativeUnits: null,
				dailyCumulativeUnits: null
			}
		],
		weeks: [
			{
				weekStart: '2026-11-14',
				weekEnd: '2026-11-20',
				payPeriodYear: 2026,
				payPeriod: 24,
				payPeriodWeek: 1,
				classification: {
					regularUnits: 800,
					overtimeUnits: 0,
					penaltyUnits: 0,
					extendedUnits: 0
				},
				netUnits: 800,
				partial: true,
				decemberPenaltyExcluded: false
			}
		],
		limitations: []
	};
}

function report(patch: Partial<Parameters<typeof buildShiftReport>[0]> = {}): ShiftReport {
	const built = buildShiftReport({
		catalog: catalog(),
		profile: { displayName: 'Alex Carrier', position: 'City Carrier', station: 'Main Office' },
		activity: [
			{
				id: 'act-keep',
				shiftDate: '2026-11-16',
				category: 'delay',
				body: 'Waited on the truck.',
				eventAt: '2026-11-16T09:10',
				createdAt: '2026-11-16T18:00:00.000Z',
				includeInReport: true,
				supervisorName: 'Sam Supervisor'
			},
			{
				id: 'act-skip',
				shiftDate: '2026-11-16',
				category: 'general',
				body: 'Leave this note off the report.',
				eventAt: null,
				createdAt: '2026-11-16T19:00:00.000Z',
				includeInReport: false,
				supervisorName: null
			}
		],
		discrepancies: [
			{
				id: 'gap-1',
				shiftDate: '2026-11-16',
				personalUnits: 800,
				officialUnits: 750,
				observedOn: '2026-11-18',
				description: 'The posted day is short.',
				requestedCorrection: 'Please review the rings.',
				status: 'open',
				includeInReport: true,
				supervisorName: 'Sam Supervisor'
			}
		],
		options: {
			includeIdentity: true,
			includeStation: true,
			includeRoutes: true,
			includeClockRings: true,
			includeHours: true,
			includeWeeklyCumulative: true,
			includeGeneralNotes: true,
			includeActivity: true,
			includeDiscrepancies: true,
			includeSupervisorNames: true
		},
		scope: { kind: 'shift', date: '2026-11-16' },
		generatedAt,
		...patch
	});
	if (!built) throw new Error('report did not build');
	return built;
}

describe('shift report formatting', () => {
	it('shows decimal hours and hours with minutes', () => {
		expect(formatHoursPair(850)).toEqual({ decimal: '8.50', hoursMinutes: '8h 30m' });
		expect(formatHoursPair(50)).toEqual({ decimal: '0.50', hoursMinutes: '0h 30m' });
		expect(formatHoursPair(1)).toEqual({ decimal: '0.01', hoursMinutes: '0h 01m' });
		expect(formatHoursPair(null)).toBeNull();
	});

	it('builds a single-shift report with an unpaid break and a missing ring left blank', () => {
		const single = report();
		expect(single.days).toHaveLength(1);
		expect(single.days[0]?.shifts[0]?.unpaidBreak).toEqual({
			decimal: '0.50',
			hoursMinutes: '0h 30m'
		});
		expect(single.days[0]?.shifts[0]?.net?.decimal).toBe('8.00');
		expect(single.summary.regular?.decimal).toBe('8.00');
		expect(single.summary.overtime?.decimal).toBe('0.00');
		expect(single.disclaimer).toBe(REPORT_DISCLAIMER);

		const withGap = report({ scope: { kind: 'week', start: '2026-11-14', end: '2026-11-20' } });
		const incomplete = withGap.days.find((day) => day.date === '2026-11-17');
		expect(incomplete?.shifts[0]?.endTour).toBeNull();
		expect(incomplete?.classification).toBeNull();
		expect(formatReportText(withGap)).toContain('End tour: Not recorded');
		expect(formatReportText(withGap)).not.toContain('8.00 (8h 00m)\nEnd tour');
	});

	it('calculates a discrepancy only from the hours that were entered', () => {
		expect(parseReportHours('8.00')).toBe(800);
		expect(parseReportHours('')).toBeNull();
		expect(discrepancyDifference(800, 750)).toBe(50);
		expect(discrepancyDifference(800, null)).toBeNull();
		const text = formatReportText(report());
		expect(text).toContain('Difference: 0.50 (0h 30m)');
		expect(text).toContain('personally recorded hours minus officially reported hours');
		expect(text.toLowerCase()).not.toContain('violation');
	});

	it('omits an activity entry that is excluded from the report', () => {
		const text = formatReportText(report());
		expect(text).toContain('Waited on the truck.');
		expect(text).not.toContain('Leave this note off the report.');
		const hidden = report({
			options: {
				includeIdentity: true,
				includeStation: true,
				includeRoutes: true,
				includeClockRings: true,
				includeHours: true,
				includeWeeklyCumulative: true,
				includeGeneralNotes: false,
				includeActivity: true,
				includeDiscrepancies: true,
				includeSupervisorNames: false
			}
		});
		const hiddenText = formatReportText(hidden);
		expect(hiddenText).not.toContain('Kept the relay case.');
		expect(hiddenText).not.toContain('Sam Supervisor');
	});
});

describe('report privacy and snapshot', () => {
	it('drops financial fields and internal ids from the serialized payload', () => {
		const built = report();
		const poisoned = {
			...built,
			hourlyCents: 3150,
			gross: '$252.00',
			netPay: 20000,
			pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
			ein: '000-00-0000',
			deduction: 12,
			tax: 9,
			credential: 'secret',
			password: 'nope',
			token: 'abc',
			summary: { ...built.summary, rateNote: '$31.50 × 1/1', flsa: '$4.00' }
		} as ShiftReport;
		const json = serializeShiftReport(poisoned);
		for (const banned of [
			'hourlyCents',
			'gross',
			'netPay',
			'pageId',
			'ein',
			'deduction',
			'tax',
			'credential',
			'password',
			'token',
			'rateNote',
			'flsa',
			'$'
		]) {
			expect(json).not.toContain(banned);
		}
		expect(json).toContain('Employee-maintained record');
		expect(formatReportText(poisoned)).not.toContain('$');
		expect(formatReportText(poisoned)).not.toContain('aaaaaaaa-bbbb');
	});

	it('keeps a snapshot after the source catalog changes', () => {
		const source = catalog();
		const built = buildShiftReport({
			catalog: source,
			profile: { displayName: 'Alex Carrier', position: 'City Carrier', station: 'Main Office' },
			activity: [],
			discrepancies: [],
			options: {
				includeIdentity: true,
				includeStation: true,
				includeRoutes: true,
				includeClockRings: true,
				includeHours: true,
				includeWeeklyCumulative: true,
				includeGeneralNotes: true,
				includeActivity: true,
				includeDiscrepancies: true,
				includeSupervisorNames: true
			},
			scope: { kind: 'shift', date: '2026-11-16' },
			generatedAt
		});
		const before = serializeShiftReport(built!);
		source.days[0]!.shifts[0]!.beginTour = '1.11';
		source.days[0]!.classification!.overtimeUnits = 999;
		expect(serializeShiftReport(built!)).toBe(before);
		expect(before).toContain('"beginTour":"8.00"');
	});

	it('can hide the hours breakdown without offering a pay field', () => {
		const built = report({
			options: {
				includeIdentity: false,
				includeStation: false,
				includeRoutes: false,
				includeClockRings: true,
				includeHours: false,
				includeWeeklyCumulative: false,
				includeGeneralNotes: false,
				includeActivity: false,
				includeDiscrepancies: false,
				includeSupervisorNames: false
			}
		});
		expect(built.summary.regular).toBeNull();
		expect(built.employee.displayName).toBeNull();
		expect(built.employee.station).toBeNull();
		expect(JSON.stringify(built)).not.toContain('hourly');
	});
});

describe('sharing fallback and print layout', () => {
	function sharedDay(data: ReportCatalog, includeNotes = false) {
		return buildShiftShare({
			catalog: data,
			profile: { displayName: 'Alex Carrier', position: 'City Carrier', station: 'Main Office' },
			activity: [],
			discrepancies: [],
			scope: { kind: 'shift', date: '2026-11-16' },
			includeNotes
		});
	}

	it('shares recorded rings and the split only for mixed craft work', () => {
		const data = catalog();
		data.days[0].shifts[0].crossCraft = { ruralUnits: 225, note: null };
		data.days[0].shifts[0].inFromLunch = '12.50';
		const shared = sharedDay(data);
		expect(shared?.text).toBe(
			[
				'Employee Shift Report',
				'Alex Carrier — City Carrier',
				'',
				'Date: 2026-11-16',
				'Hours worked: 8.00 hours (8h 00m)',
				'Begin tour: 8.00',
				'End tour: 16.50',
				'Work performed: Both city and rural',
				'Rural hours: 2.25 hours (2h 15m)',
				'City hours: 5.75 hours (5h 45m)',
				'',
				'via stepweaver.dev'
			].join('\n')
		);
	});

	it('does not repeat all-city hours or mention breaks even when recorded', () => {
		const shared = sharedDay(catalog());
		expect(shared?.text).toBe(
			[
				'Employee Shift Report',
				'Alex Carrier — City Carrier',
				'',
				'Date: 2026-11-16',
				'Hours worked: 8.00 hours (8h 00m)',
				'Begin tour: 8.00',
				'End tour: 16.50',
				'Work performed: City',
				'',
				'via stepweaver.dev'
			].join('\n')
		);
	});

	it('preserves uncertainty instead of inventing a craft split', () => {
		const data = catalog();
		data.days[0].shifts[0].crossCraft = { ruralUnits: null, note: null };
		const shared = sharedDay(data);
		expect(shared?.text).toContain('Work performed: Rural (split not confirmed)');
		expect(shared?.text).not.toContain('Rural hours:');
		expect(shared?.text).not.toContain('City hours:');
	});

	it('keeps overlapping hours unconfirmed without promising a craft split', () => {
		const data = catalog();
		data.days[0].shifts[0].reasons = ['overlapping-shifts'];
		data.days[0].shifts[0].crossCraft = { ruralUnits: 800, note: null };
		const shared = sharedDay(data);
		expect(shared?.text).toContain('Hours worked: Not confirmed');
		expect(shared?.text).toContain('Work performed: Rural (split not confirmed)');
		expect(shared?.text).not.toContain('Rural hours:');
	});

	it('retains notes when explicitly included', () => {
		const data = catalog();
		expect(sharedDay(data)?.text).not.toContain('Kept the relay case.');
		expect(sharedDay(data, true)?.text).toContain('Notes:\n- Kept the relay case.');
	});

	it('uses the clipboard or a download when native sharing is unavailable', () => {
		expect(shareMethod({ webShare: true, clipboard: true })).toBe('web-share');
		expect(shareMethod({ webShare: false, clipboard: true })).toBe('clipboard');
		expect(shareMethod({ webShare: false, clipboard: false })).toBe('download');
	});

	it('stacks the preview on a phone width and keeps a print-safe document', () => {
		expect(reportPreviewLayout(390)).toBe('stacked');
		expect(reportPreviewLayout(1280)).toBe('document');
		const outline = reportDocumentOutline(report());
		expect(outline[0]).toBe('Employee Shift Report');
		expect(outline.at(-1)).toBe('Disclaimer');
		const source = readFileSync(
			new URL('../components/payroll/ShiftReportSheet.svelte', import.meta.url),
			'utf8'
		);
		expect(source).toContain('@media print');
		expect(source).toContain('#ffffff');
		expect(source).toContain('white-space: pre-wrap');
		expect(source).toContain('let includeNotes = $state(false)');
		expect(source).toContain('navigator.share({ text: preview.text })');
		expect(source).toContain('overflow-wrap: anywhere');
		expect(source).not.toContain('includePay');
		expect(source).not.toContain('hourly rate');
	});

	it('attaches a route label without inventing one', () => {
		const stamped = attachRouteLabels(catalog(), [{ date: '2026-11-16', label: 'Route 12' }]);
		expect(stamped.days[0]?.routeLabel).toBe('Route 12');
		expect(stamped.days[1]?.routeLabel).toBeNull();
	});
});
