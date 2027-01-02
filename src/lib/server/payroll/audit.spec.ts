import { describe, expect, it } from 'vitest';
import { buildPayAudit, payAuditCsv } from './audit';
import { uspsPayPeriod } from './clock';
import { parseOfficialPayroll } from './history';
import { settleTimeline } from './earnings';
import { CARRIER_PAY_RULES, penaltyExcluded, premiumCents } from './parameters';

describe('pay audit', () => {
	const rates = [
		{
			effective: '2026-01-01',
			hourlyCents: 3000,
			annualSalaryCents: 6240000,
			nightDifferentialCents: 100
		}
	];
	const records = [
		{
			kind: 'shift' as const,
			date: '2026-12-12',
			start: '08:00',
			end: '16:00',
			lunchMinutes: 0,
			lunchStart: null
		},
		{
			kind: 'shift' as const,
			date: '2026-12-19',
			start: '08:00',
			end: '16:00',
			lunchMinutes: 0,
			lunchStart: null
		}
	];
	it('keeps absent statements blank rather than inventing shortages', () => {
		const weeks = settleTimeline(records, '2027-01-02', { rates, rules: CARRIER_PAY_RULES });
		const periods = buildPayAudit(weeks, null);
		expect(periods[0]).toMatchObject({
			key: '2026-27',
			expected: 48000,
			reported: null,
			delta: null
		});
		expect(payAuditCsv(periods)).toContain('"480.00","","",""');
	});
	it('does not compare reconciled amounts as independent journal estimates', () => {
		const weeks = settleTimeline(
			[{ ...records[0], reconciledCents: 24000 }, records[1]],
			'2027-01-02',
			{ rates, rules: CARRIER_PAY_RULES }
		);
		expect(buildPayAudit(weeks, null)[0].expected).toBeNull();
	});
	it('compares the independent estimate, excludes actual FLSA from the delta, and retains net', () => {
		const history = parseOfficialPayroll(
			JSON.stringify({
				version: 1,
				classification: 'ptf-city-carrier',
				step: 'B',
				extendedOvertimeValidated: false,
				rates,
				statements: [
					{
						payPeriod: 27,
						year: 2026,
						payDate: '2026-12-31',
						periodStart: '2026-12-12',
						periodEnd: '2026-12-25',
						grossCents: 45100,
						netCents: 35000,
						yearToDateGrossCents: 45100,
						yearToDateNetCents: 35000,
						weeks: [
							{
								index: 1,
								lines: [
									{ code: '052', units: 700, cents: 21000 },
									{ code: 'FLSA', units: null, cents: 100 }
								]
							},
							{ index: 2, lines: [{ code: '052', units: 800, cents: 24000 }] }
						]
					}
				]
			})
		);
		expect(history).not.toBeNull();
		const weeks = settleTimeline(records, '2027-01-02', { rates, rules: CARRIER_PAY_RULES });
		const period = buildPayAudit(weeks, history)[0];
		expect(period).toMatchObject({
			expected: 48000,
			reported: 45100,
			flsa: 100,
			delta: 3000,
			net: 35000,
			status: 'Review difference'
		});
		expect(period.weeks[0]).toMatchObject({ worked: 800, reportedWork: 700, delta: 3000 });
	});
	it('uses public Step B annual salary without rounding the premium rate first', () => {
		expect(premiumCents(1000, 5251000, { numerator: 3, denominator: 2 })).toBe(37868);
		expect(premiumCents(1000, 5251000, { numerator: 2, denominator: 1 })).toBe(50490);
		expect(premiumCents(1000, 5251000, { numerator: 1, denominator: 4 })).toBe(6311);
	});
	it('uses announced dates, including the November boundary', () => {
		expect(penaltyExcluded('2026-11-27')).toBe(false);
		expect(penaltyExcluded('2026-11-28')).toBe(true);
		expect(penaltyExcluded('2026-12-25')).toBe(true);
		expect(penaltyExcluded('2026-12-26')).toBe(false);
	});
	it('does not repeat the 27-period 2026 calendar indefinitely', () => {
		expect(uspsPayPeriod('2026-12-25')).toEqual({ year: 2026, payPeriod: 27, week: 2 });
		expect(uspsPayPeriod('2026-12-26')).toEqual({ year: 2027, payPeriod: 1, week: 1 });
		expect(uspsPayPeriod('2027-12-25')).toEqual({ year: 2028, payPeriod: 1, week: 1 });
	});
});
