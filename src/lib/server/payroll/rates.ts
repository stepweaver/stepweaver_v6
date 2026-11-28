import { FTR_HOURS_PER_YEAR, roundDiv, type RateEntry } from './parameters';

/**
 * Columns on the existing Carrier Pay Rates database.
 * The server reads this database. It does not create one.
 * Amounts are decimal dollars, not cents.
 */
export const PAY_RATE_PROPERTY_NAMES = [
	'Name',
	'Effective Date',
	'Pay Step',
	'PTF Hourly Rate',
	'Equivalent FTR Annual Salary',
	'Night Differential Rate',
	'Notes'
] as const;

function record(value: unknown): Record<string, unknown> | null {
	if (!value || typeof value !== 'object') return null;
	return value as Record<string, unknown>;
}

function dateValue(property: unknown): string | null {
	const body = record(property);
	const date = body ? record(body.date) : null;
	const start = date?.start;
	if (typeof start !== 'string') return null;
	const day = start.trim().slice(0, 10);
	return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

function textValue(property: unknown, key: 'title' | 'rich_text'): string {
	const body = record(property);
	const parts = body?.[key];
	if (!Array.isArray(parts)) return '';
	return parts
		.map((part) => {
			const item = record(part);
			return typeof item?.plain_text === 'string' ? item.plain_text : '';
		})
		.join('')
		.trim();
}

function dollarValue(property: unknown): number | null {
	const body = record(property);
	if (!body || typeof body.number !== 'number' || !Number.isFinite(body.number)) return null;
	return body.number;
}

/** Notion stores decimal dollars. Half a cent rounds up, matching ELM 432.23. */
export function dollarsToCents(dollars: number): number | null {
	if (!Number.isFinite(dollars) || dollars < 0) return null;
	const [whole, frac = ''] = dollars.toFixed(6).split('.');
	const micros = Number(whole) * 1_000_000 + Number((frac + '000000').slice(0, 6));
	if (!Number.isSafeInteger(micros)) return null;
	return roundDiv(micros, 10_000);
}

function payPeriodBaseline(notes: string): boolean {
	const text = notes.toLowerCase();
	return text.includes('pay-period start') || text.includes('pay period start');
}

/**
 * One bad row rejects the table. A missing annual salary would hide the
 * holiday portion inside overtime and Sunday premium.
 */
export function parsePayRatePages(pages: readonly unknown[]): RateEntry[] | null {
	const rates: RateEntry[] = [];
	const seen = new Set<string>();
	for (const page of pages) {
		const body = record(page);
		const properties = body ? record(body.properties) : null;
		if (!properties) return null;
		const effective = dateValue(properties['Effective Date']);
		const hourly = dollarsToCents(dollarValue(properties['PTF Hourly Rate']) ?? Number.NaN);
		const annual = dollarsToCents(
			dollarValue(properties['Equivalent FTR Annual Salary']) ?? Number.NaN
		);
		const night = dollarsToCents(dollarValue(properties['Night Differential Rate']) ?? Number.NaN);
		if (!effective || hourly === null || annual === null || night === null || seen.has(effective)) {
			return null;
		}
		seen.add(effective);
		const payStep = textValue(properties['Pay Step'], 'rich_text');
		const notes = textValue(properties.Notes, 'rich_text');
		const baseHourlyCents = roundDiv(annual, FTR_HOURS_PER_YEAR);
		const stepAa = payStep.trim().toUpperCase() === 'AA';
		rates.push({
			effective,
			hourlyCents: stepAa ? baseHourlyCents : hourly,
			baseHourlyCents,
			nightDifferentialCents: night,
			annualSalaryCents: annual,
			name: textValue(properties.Name, 'title') || 'Pay rate',
			payStep,
			notes,
			payPeriodBaseline: payPeriodBaseline(notes)
		});
	}
	return rates;
}
