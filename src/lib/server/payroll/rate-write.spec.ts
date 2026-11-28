import { describe, expect, it } from 'vitest';
import type { NotionFetcher } from '$lib/server/writing/notion';
import { appendPayRate, parsePayRateForm, payRateCreateBody } from './rate-write';

const FIELDS = {
	name: 'Step C',
	effective: '2026-11-28',
	payStep: 'c',
	hourly: '27.12',
	annual: '56,409.60',
	night: '1.18',
	notes: 'Step increase'
};

function ratePage(effective: string) {
	return {
		properties: {
			Name: { title: [{ plain_text: 'Step B baseline' }] },
			'Effective Date': { date: { start: effective } },
			'Pay Step': { rich_text: [{ plain_text: 'B' }] },
			'PTF Hourly Rate': { number: 20.88 },
			'Equivalent FTR Annual Salary': { number: 41600 },
			'Night Differential Rate': { number: 1 },
			Notes: { rich_text: [] }
		}
	};
}

function schema() {
	return {
		data_sources: [{ id: 'rates-source' }],
		properties: {
			Name: { id: 'name-id', type: 'title' },
			'Effective Date': { id: 'effective-id', type: 'date' },
			'Pay Step': { id: 'step-id', type: 'rich_text' },
			'PTF Hourly Rate': { id: 'ptf-id', type: 'number' },
			'Equivalent FTR Annual Salary': { id: 'annual-id', type: 'number' },
			'Night Differential Rate': { id: 'night-id', type: 'number' },
			Notes: { id: 'notes-id', type: 'rich_text' }
		}
	};
}

describe('pay rate form', () => {
	it('validates a new effective-dated row', () => {
		const parsed = parsePayRateForm(FIELDS);
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.draft.payStep).toBe('C');
		expect(parsed.draft.hourlyCents).toBe(2_712);
		expect(parsed.draft.annualCents).toBe(5_640_960);
		expect(parsed.draft.nightCents).toBe(118);
		expect(parsePayRateForm({ ...FIELDS, effective: '2026-02-31' }).ok).toBe(false);
		expect(parsePayRateForm({ ...FIELDS, hourly: '-1' }).ok).toBe(false);
		expect(parsePayRateForm({ ...FIELDS, annual: '10' }).ok).toBe(false);
		expect(parsePayRateForm({ ...FIELDS, payStep: '12' }).ok).toBe(false);
	});

	it('builds a create body and does not name an existing page', () => {
		const parsed = parsePayRateForm(FIELDS);
		if (!parsed.ok) return;
		const body = payRateCreateBody(
			{ databaseId: 'rates-db', dataSourceId: 'rates-source' },
			parsed.draft
		);
		expect(body.parent).toEqual({ type: 'data_source_id', data_source_id: 'rates-source' });
		expect(JSON.stringify(body)).not.toContain('page_id');
		expect(body.properties['PTF Hourly Rate'].number).toBe(27.12);
	});

	it('adds a page and leaves the existing effective date untouched', async () => {
		const calls: { method: string; url: string; body?: string }[] = [];
		const fetcher: NotionFetcher = async (url, init) => {
			calls.push({
				method: init?.method ?? 'GET',
				url,
				body: init?.body ? String(init.body) : undefined
			});
			if ((init?.method ?? 'GET') !== 'POST') return Response.json(schema());
			if (url.includes('/query')) {
				return Response.json({
					results: [ratePage('2026-05-16')],
					has_more: false,
					next_cursor: null
				});
			}
			return Response.json({ id: 'new-page' });
		};
		const saved = await appendPayRate({
			fetcher,
			apiKey: 'secret',
			databaseId: 'rates-db',
			fields: FIELDS
		});
		expect(saved.ok).toBe(true);
		const create = calls.find((call) => call.url === 'https://api.notion.com/v1/pages');
		expect(create?.method).toBe('POST');
		expect(create?.body).toContain('2026-11-28');
		expect(calls.some((call) => call.method === 'PATCH' || call.method === 'DELETE')).toBe(false);
		expect(calls.some((call) => call.url.includes('2026-05-16'))).toBe(false);
	});

	it('refuses a duplicate effective date before writing', async () => {
		const calls: string[] = [];
		const fetcher: NotionFetcher = async (url, init) => {
			calls.push(`${init?.method ?? 'GET'} ${url}`);
			if ((init?.method ?? 'GET') !== 'POST') return Response.json(schema());
			return Response.json({
				results: [ratePage('2026-11-28')],
				has_more: false,
				next_cursor: null
			});
		};
		const saved = await appendPayRate({
			fetcher,
			apiKey: 'secret',
			databaseId: 'rates-db',
			fields: FIELDS
		});
		expect(saved).toEqual({
			ok: false,
			error: 'That effective date is already on file. Existing rows were not changed.'
		});
		expect(calls.some((call) => call.includes('/v1/pages'))).toBe(false);
	});
});
