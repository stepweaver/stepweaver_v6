import {
	queryNotionDatabase,
	NotionIncompleteError,
	NotionRequestError,
	type NotionFetcher
} from '$lib/server/writing/notion';
import { PAY_RATE_PROPERTY_NAMES, parsePayRatePages } from './rates';

const NOTION_VERSION = '2025-09-03';
const ALL_RATES = {
	or: [
		{ property: 'Effective Date', date: { is_not_empty: true } },
		{ property: 'Effective Date', date: { is_empty: true } }
	]
} as const;

export type PayRateDraft = {
	name: string;
	effective: string;
	payStep: string;
	hourlyCents: number;
	annualCents: number;
	nightCents: number;
	notes: string;
};

export type PayRateWriteResult = { ok: true } | { ok: false; error: string };

function hasControl(value: string): boolean {
	for (let index = 0; index < value.length; index += 1) {
		if (value.charCodeAt(index) < 32) return true;
	}
	return false;
}

function textField(value: string, max: number): string | null {
	const trimmed = value.trim();
	if (!trimmed || trimmed.length > max || hasControl(trimmed)) return null;
	return trimmed;
}

function calendarDay(value: string): string | null {
	const day = value.trim();
	if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
	const [year, month, date] = day.split('-').map(Number);
	if (!year || !month || !date) return null;
	if (year < 2020 || year > 2100) return null;
	const parsed = new Date(Date.UTC(year, month - 1, date));
	if (
		parsed.getUTCFullYear() !== year ||
		parsed.getUTCMonth() !== month - 1 ||
		parsed.getUTCDate() !== date
	) {
		return null;
	}
	return day;
}

function moneyCents(value: string, minCents: number, maxCents: number): number | null {
	const trimmed = value.trim().replaceAll(',', '').replace(/^\$/, '');
	if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
	const [whole, fraction = ''] = trimmed.split('.');
	const cents = Number(whole) * 100 + Number((fraction + '00').slice(0, 2));
	if (!Number.isSafeInteger(cents) || cents < minCents || cents > maxCents) return null;
	return cents;
}

export function parsePayRateForm(fields: {
	name: string;
	effective: string;
	payStep: string;
	hourly: string;
	annual: string;
	night: string;
	notes: string;
}): { ok: true; draft: PayRateDraft } | { ok: false; error: string } {
	const name = textField(fields.name, 80);
	const effective = calendarDay(fields.effective);
	const payStep = textField(fields.payStep, 4);
	const hourlyCents = moneyCents(fields.hourly, 1, 20_000);
	const annualCents = moneyCents(fields.annual, 100_000, 50_000_000);
	const nightCents = moneyCents(fields.night, 0, 2_000);
	const notes = fields.notes.trim();
	if (!name) return { ok: false, error: 'Name needs 1 to 80 characters.' };
	if (!effective) return { ok: false, error: 'Effective date needs a real calendar day.' };
	if (!payStep || !/^[A-Za-z]{1,2}$/.test(payStep)) {
		return { ok: false, error: 'Pay step needs one or two letters.' };
	}
	if (hourlyCents === null) return { ok: false, error: 'PTF hourly rate needs dollars and cents.' };
	if (annualCents === null) {
		return { ok: false, error: 'Equivalent full-time annual salary needs dollars and cents.' };
	}
	if (nightCents === null)
		return { ok: false, error: 'Night differential needs dollars and cents.' };
	if (notes.length > 400 || hasControl(notes)) {
		return { ok: false, error: 'Notes need 400 characters or fewer on one line.' };
	}
	return {
		ok: true,
		draft: {
			name,
			effective,
			payStep: payStep.toUpperCase(),
			hourlyCents,
			annualCents,
			nightCents,
			notes
		}
	};
}

function dollars(cents: number): number {
	return Number((cents / 100).toFixed(2));
}

function richText(content: string) {
	return content ? [{ type: 'text', text: { content } }] : [];
}

export function payRateCreateBody(
	parent: { databaseId: string; dataSourceId: string },
	draft: PayRateDraft
) {
	return {
		parent: parent.dataSourceId
			? { type: 'data_source_id', data_source_id: parent.dataSourceId }
			: { type: 'database_id', database_id: parent.databaseId },
		properties: {
			Name: { title: richText(draft.name) },
			'Effective Date': { date: { start: draft.effective } },
			'Pay Step': { rich_text: richText(draft.payStep) },
			'PTF Hourly Rate': { number: dollars(draft.hourlyCents) },
			'Equivalent FTR Annual Salary': { number: dollars(draft.annualCents) },
			'Night Differential Rate': { number: dollars(draft.nightCents) },
			Notes: { rich_text: richText(draft.notes) }
		}
	};
}

function dataSourceId(body: unknown): string {
	if (
		!body ||
		typeof body !== 'object' ||
		!Array.isArray((body as { data_sources?: unknown }).data_sources)
	) {
		return '';
	}
	for (const source of (body as { data_sources: unknown[] }).data_sources) {
		if (!source || typeof source !== 'object') continue;
		const id = (source as { id?: unknown }).id;
		if (typeof id === 'string' && id) return id;
	}
	return '';
}

/**
 * Adds one Carrier Pay Rates page. It does not patch or archive an existing page.
 */
export async function appendPayRate(options: {
	fetcher: NotionFetcher;
	apiKey: string;
	databaseId: string;
	fields: {
		name: string;
		effective: string;
		payStep: string;
		hourly: string;
		annual: string;
		night: string;
		notes: string;
	};
}): Promise<PayRateWriteResult> {
	const parsed = parsePayRateForm(options.fields);
	if (!parsed.ok) return parsed;
	const draft = parsed.draft;
	try {
		const retrieved = await options.fetcher(
			`https://api.notion.com/v1/databases/${options.databaseId}`,
			{
				headers: {
					Authorization: `Bearer ${options.apiKey}`,
					'Notion-Version': NOTION_VERSION
				}
			}
		);
		if (!retrieved.ok)
			return { ok: false, error: 'The rate table could not be read. No row was added.' };
		const schema = (await retrieved.json()) as unknown;
		const pages = await queryNotionDatabase(options.fetcher, options.apiKey, options.databaseId, {
			filterFor: () => ALL_RATES,
			propertyNames: PAY_RATE_PROPERTY_NAMES
		});
		const existing = parsePayRatePages(pages);
		if (!existing) {
			return { ok: false, error: 'The current rate table could not be read. No row was added.' };
		}
		if (existing.some((rate) => rate.effective === draft.effective)) {
			return {
				ok: false,
				error: 'That effective date is already on file. Existing rows were not changed.'
			};
		}
		const created = await options.fetcher('https://api.notion.com/v1/pages', {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${options.apiKey}`,
				'Notion-Version': NOTION_VERSION,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify(
				payRateCreateBody(
					{ databaseId: options.databaseId, dataSourceId: dataSourceId(schema) },
					draft
				)
			)
		});
		if (!created.ok || created.status >= 300) {
			return { ok: false, error: 'The rate was not saved. Existing rows were not changed.' };
		}
		return { ok: true };
	} catch (error) {
		if (error instanceof NotionRequestError) console.error(error.operation, error.status);
		else if (error instanceof NotionIncompleteError) console.error(error.operation);
		else console.error('payroll-rate');
		return { ok: false, error: 'The rate was not saved. Existing rows were not changed.' };
	}
}
