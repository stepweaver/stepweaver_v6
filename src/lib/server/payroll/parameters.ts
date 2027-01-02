/**
 * Postal pay rules used to classify clock rings.
 *
 * Hours are USPS clock units: 100 units = 1.00 hour. Notice 30 converts a
 * clock minute to hundredths by rounding minutes × 100 / 60. Money is integer
 * cents. ELM 432.23 rounds half a cent up.
 *
 * The scheduled-tour adjustment in ELM 432.463 (7.92–8.08 hours becoming
 * 8.00) is not applied. These rows have no bid schedule, and ELM 432.462 pays
 * part-time flexible and similar employees from actual rings. Out-of-schedule
 * premium and guarantee pay are also omitted: both need a schedule or a
 * call-in, which these columns do not contain.
 *
 * What is applied:
 * - ELM 432.42 / Article 8.2.A: service week is Saturday through Friday.
 * - ELM 434.131 and Article 8.4: overtime after 8.00 hours in a service day
 *   or 40.00 paid hours in a service week, at 3/2 of the basic hourly rate.
 * - Article 8.4.C and 8.4.E: penalty overtime at 2/1 after 10.00 hours in a
 *   service day or 56.00 hours in a service week, except during the announced four-service-week exclusion.
 * - Article 8.4.G, effective 2025-07-01: 5/2 after 12.00 hours in a service
 *   day or 60.00 hours in a service week. December still suppresses the 2/1
 *   penalty. The 5/2 rate stays, because 8.4.C names penalty overtime only.
 * - Article 8.4.F: when two overtime or premium multipliers could apply to
 *   the same hour, the higher one is used. They are not added.
 * - Article 8.6 and ELM 434.34: Sunday premium is an extra 25 percent, capped
 *   at 8.00 hours per tour and 16.00 hours per service week. It is paid in
 *   addition to straight time. Article 8.4.F does not also pay it on an hour
 *   that is already overtime, penalty, or the 2.5 rate. A Sunday overlap that
 *   is only the 0.08-hour clock fringe is not premium.
 * - Article 8.7 and ELM 434.21: night differential is a flat amount for work
 *   from 18:00 to 06:00, paid in addition to other premiums, and it is not
 *   multiplied by the overtime rate. The JCAM treats it as outside the
 *   Article 8.4.F ceiling. ELM 432.464 drops it when the only night time is a
 *   clock ring 0.08 hour or less before 06:00 or after 18:00.
 * - ELM 432.33: the meal is unpaid. A missing meal is not treated as zero
 *   and not treated as thirty minutes.
 *
 * Basic hourly rates and the night-differential flat amount change on their
 * own effective dates. The private Carrier Pay Rates database supplies them.
 * `PAYROLL_RATE_TABLE` is the fallback when that database id is unset.
 * Neither source is committed. Hours are still classified when a rate is
 * missing; dollars are left unset.
 *
 * Article 11.7: a PTF does not receive holiday pay as such. The straight-time
 * hourly rate is the annual salary divided by 1,992, which already includes
 * the eleven holidays. That holiday portion is not used for overtime or for
 * the Sunday premium. Those use the base hourly rate, the annual salary
 * divided by 2,080. Step AA does not receive the 1,992 loading. Work on
 * December 25, and not on a substituted observance, adds half the straight-time
 * rate for up to 8.00 hours. That Christmas premium is not paid on overtime
 * hours, and it is added on top of Sunday premium. Other holidays do not add
 * holiday-worked pay for a PTF.
 */

export type Fraction = {
	numerator: number;
	denominator: number;
};

export type PremiumRule = {
	/** First service day this rule applies, inclusive. */
	effective: string;
	dailyStraightUnits: number;
	dailyPenaltyAfterUnits: number;
	dailyExtendedAfterUnits: number;
	weeklyStraightUnits: number;
	weeklyPenaltyAfterUnits: number;
	weeklyExtendedAfterUnits: number;
	overtime: Fraction;
	penalty: Fraction;
	extended: Fraction;
	/** 5/4 is straight time plus the 25 percent Sunday premium. */
	sunday: Fraction;
	sundayCapUnits: number;
	/** ELM 434.31 caps Sunday premium at 16.00 hours in a service week. */
	sundayWeekCapUnits: number;
	/** Calendar months, 1 through 12, in which the 2/1 penalty is not paid. */
	penaltyExclusionMonths: readonly number[];
	extendedPremium: boolean;
	/** Clock units from midnight. 1800 is 18:00. */
	nightStartUnit: number;
	/** Clock units from midnight. 600 is 06:00. */
	nightEndUnit: number;
	/** 8 units is the 0.08-hour clock-ring leeway. */
	leewayUnits: number;
};

/** Article 11.7. Full-time annual salary divided by this is the base hourly rate. */
export const FTR_HOURS_PER_YEAR = 2080;

/** Article 11.7. PTF straight time, other than Step AA, uses this divisor. */
export const PTF_HOURS_PER_YEAR = 1992;

/** Article 11.7 caps Christmas-worked pay at 8.00 hours. */
export const CHRISTMAS_WORKED_CAP_UNITS = 800;

export type RateEntry = {
	/** First service day this rate applies, inclusive. */
	effective: string;
	/**
	 * Straight-time hourly cents. For a PTF other than Step AA this is the
	 * annual salary divided by 1,992, holiday compensation included.
	 */
	hourlyCents: number;
	/**
	 * Base hourly cents for overtime and Sunday premium. The holiday portion
	 * inside `hourlyCents` is not included. Omit it to use `hourlyCents`.
	 */
	baseHourlyCents?: number;
	/** Flat cents per hour. Article 8.7, not a percentage of the hourly rate. */
	nightDifferentialCents: number;
	/** Equivalent full-time annual salary in cents, when the rate row has one. */
	annualSalaryCents?: number;
	name?: string;
	payStep?: string;
	notes?: string;
	/**
	 * The effective date is the first covered pay-period start, not a verified
	 * personnel-action date.
	 */
	payPeriodBaseline?: boolean;
};

export type PayrollSchedule = {
	rules: readonly PremiumRule[];
	rates: readonly RateEntry[];
	/** Where the rates were read. Fixture rates are synthetic. */
	origin?: 'notion' | 'table' | 'fixture' | 'history';
};

const STRAIGHT: Fraction = { numerator: 1, denominator: 1 };

const sharedRule = {
	dailyStraightUnits: 800,
	dailyPenaltyAfterUnits: 1000,
	dailyExtendedAfterUnits: 1200,
	weeklyStraightUnits: 4000,
	weeklyPenaltyAfterUnits: 5600,
	weeklyExtendedAfterUnits: 6000,
	overtime: { numerator: 3, denominator: 2 },
	penalty: { numerator: 2, denominator: 1 },
	extended: { numerator: 5, denominator: 2 },
	sunday: { numerator: 5, denominator: 4 },
	sundayCapUnits: 800,
	sundayWeekCapUnits: 1600,
	penaltyExclusionMonths: [12],
	nightStartUnit: 1800,
	nightEndUnit: 600,
	leewayUnits: 8
} as const;

/**
 * City-carrier overtime structure this module will apply.
 * The 2013 date marks the modern night-differential and Article 8 shape
 * documented for this app. It is not a reproduction of every earlier contract.
 * July 1, 2025 is the effective date given for the Article 8 hour-limit
 * changes that include the 5/2 rate past 12 and 60 hours.
 */
export const CARRIER_PAY_RULES: readonly PremiumRule[] = [
	{
		...sharedRule,
		effective: '2013-01-12',
		extendedPremium: false
	},
	{
		...sharedRule,
		effective: '2025-07-01',
		extendedPremium: true
	}
];

export function roundDiv(numerator: number, denominator: number): number {
	if (!Number.isInteger(numerator) || !Number.isInteger(denominator) || denominator <= 0) {
		throw new Error('Payroll division needs an integer numerator and a positive divisor');
	}
	const negative = numerator < 0;
	const absolute = Math.abs(numerator);
	const quotient = Math.floor(absolute / denominator);
	const remainder = absolute % denominator;
	const rounded = remainder * 2 >= denominator ? quotient + 1 : quotient;
	return negative ? -rounded : rounded;
}

export function earningsCents(units: number, hourlyCents: number, fraction: Fraction): number {
	return roundDiv(units * hourlyCents * fraction.numerator, 100 * fraction.denominator);
}

/**
 * Overtime, penalty, the 2.5 rate, or the Sunday premium portion.
 * Divides the annual salary by 2,080 inside the line total. The hourly
 * premium rate is not rounded first.
 */
export function premiumCents(units: number, annualSalaryCents: number, fraction: Fraction): number {
	return roundDiv(
		units * annualSalaryCents * fraction.numerator,
		100 * FTR_HOURS_PER_YEAR * fraction.denominator
	);
}

export function higherFraction(left: Fraction, right: Fraction): Fraction {
	const cross = left.numerator * right.denominator - right.numerator * left.denominator;
	return cross >= 0 ? left : right;
}

export function sameFraction(left: Fraction, right: Fraction): boolean {
	return left.numerator * right.denominator === right.numerator * left.denominator;
}

export function straightFraction(): Fraction {
	return STRAIGHT;
}

/** Announced USPS penalty exclusion windows. Unannounced years retain the
 * historical December estimate; do not treat those dates as audited. */
export function penaltyExcluded(date: string): boolean {
	const year = date.slice(0, 4);
	if (year === '2025') return date >= '2025-11-29' && date <= '2025-12-26';
	if (year === '2026') return date >= '2026-11-28' && date <= '2026-12-25';
	return date.slice(5, 7) === '12';
}

export function multiplierFor(
	index: number,
	rule: PremiumRule,
	scope: 'day' | 'week',
	date: string
): Fraction {
	const straight = scope === 'day' ? rule.dailyStraightUnits : rule.weeklyStraightUnits;
	const penaltyAfter = scope === 'day' ? rule.dailyPenaltyAfterUnits : rule.weeklyPenaltyAfterUnits;
	const extendedAfter =
		scope === 'day' ? rule.dailyExtendedAfterUnits : rule.weeklyExtendedAfterUnits;
	if (index < straight) return STRAIGHT;
	if (rule.extendedPremium && index >= extendedAfter) return rule.extended;
	if (!penaltyExcluded(date) && index >= penaltyAfter) return rule.penalty;
	return rule.overtime;
}

export function ruleFor(date: string, rules: readonly PremiumRule[]): PremiumRule | null {
	let chosen: PremiumRule | null = null;
	for (const rule of rules) {
		if (rule.effective <= date && (!chosen || rule.effective > chosen.effective)) chosen = rule;
	}
	return chosen;
}

export function rateFor(date: string, rates: readonly RateEntry[]): RateEntry | null {
	let chosen: RateEntry | null = null;
	for (const rate of rates) {
		if (rate.effective <= date && (!chosen || rate.effective > chosen.effective)) chosen = rate;
	}
	return chosen;
}

function optionalCents(value: unknown, allowZero: boolean): number | undefined | 'invalid' {
	if (value === undefined) return undefined;
	if (!Number.isInteger(value)) return 'invalid';
	const cents = value as number;
	if (cents < 0 || (!allowZero && cents === 0)) return 'invalid';
	return cents;
}

function optionalText(value: unknown): string | undefined | 'invalid' {
	if (value === undefined) return undefined;
	if (typeof value !== 'string') return 'invalid';
	return value;
}

export function parseRateTable(raw: string | undefined): RateEntry[] | null {
	if (!raw?.trim()) return [];
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return null;
	}
	if (!Array.isArray(parsed)) return null;
	const rates: RateEntry[] = [];
	const seen = new Set<string>();
	for (const entry of parsed) {
		if (!entry || typeof entry !== 'object') return null;
		const record = entry as Record<string, unknown>;
		if (typeof record.effective !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.effective)) {
			return null;
		}
		if (!Number.isInteger(record.hourlyCents) || !Number.isInteger(record.nightDifferentialCents)) {
			return null;
		}
		const hourlyCents = record.hourlyCents as number;
		const nightDifferentialCents = record.nightDifferentialCents as number;
		if (hourlyCents < 0 || nightDifferentialCents < 0 || seen.has(record.effective)) return null;
		const annualSalaryCents = optionalCents(record.annualSalaryCents, false);
		const baseHourlyCents = optionalCents(record.baseHourlyCents, true);
		if (annualSalaryCents === 'invalid' || baseHourlyCents === 'invalid') return null;
		const name = optionalText(record.name);
		const payStep = optionalText(record.payStep);
		const notes = optionalText(record.notes);
		if (name === 'invalid' || payStep === 'invalid' || notes === 'invalid') return null;
		if (record.payPeriodBaseline !== undefined && typeof record.payPeriodBaseline !== 'boolean') {
			return null;
		}
		seen.add(record.effective);
		rates.push({
			effective: record.effective,
			hourlyCents,
			nightDifferentialCents,
			...(annualSalaryCents === undefined ? {} : { annualSalaryCents }),
			...(baseHourlyCents === undefined ? {} : { baseHourlyCents }),
			...(name === undefined ? {} : { name }),
			...(payStep === undefined ? {} : { payStep }),
			...(notes === undefined ? {} : { notes }),
			...(record.payPeriodBaseline === undefined
				? {}
				: { payPeriodBaseline: record.payPeriodBaseline })
		});
	}
	return rates;
}
