import { describe, expect, it } from 'vitest';
import type { NotionFetcher } from '$lib/server/writing/notion';
import {
	fieldJournalPatchBody,
	parseFieldJournalForm,
	updateFieldJournalEntry
} from './journal-write';
import { publishPublicField, tourEntryCreateBody } from './entry-write';

describe('field journal form', () => {
	it('keeps empty miles and weight as null, never zero', () => {
		const parsed = parseFieldJournalForm({
			pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
			miles: '',
			weightLbs: '  ',
			publishPublic: 'no'
		});
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.draft).toEqual({
			pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
			miles: null,
			weightLbs: null,
			publishPublic: false,
			week: null
		});
		expect(fieldJournalPatchBody(parsed.draft)).toEqual({
			properties: {
				'Miles Walked': { number: null },
				'Weight Lbs': { number: null },
				'Publish Public': { checkbox: false }
			}
		});
	});

	it('accepts a real zero for miles and a positive weigh-in', () => {
		const parsed = parseFieldJournalForm({
			pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
			miles: '0',
			weightLbs: '198.4',
			publishPublic: 'yes',
			week: '2026-11-28'
		});
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.draft).toMatchObject({
			miles: 0,
			weightLbs: 198.4,
			publishPublic: true,
			week: '2026-11-28'
		});
	});

	it('rejects zero weight and a bad page id', () => {
		expect(
			parseFieldJournalForm({
				pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
				miles: '',
				weightLbs: '0',
				publishPublic: 'yes'
			}).ok
		).toBe(false);
		expect(
			parseFieldJournalForm({
				pageId: 'not-a-page',
				miles: '3',
				weightLbs: '',
				publishPublic: 'yes'
			}).ok
		).toBe(false);
	});

	it('keeps publish off when the field is omitted even if miles or weight is present', () => {
		expect(publishPublicField(undefined, 3.5, null)).toBe(false);
		expect(publishPublicField(undefined, null, 200)).toBe(false);
		expect(publishPublicField(undefined, null, null)).toBe(false);
		expect(publishPublicField('no', 3.5, null)).toBe(false);
		expect(publishPublicField('yes', null, null)).toBe(true);
	});
});

describe('field journal patch', () => {
	it('patches only Miles Walked, Weight Lbs, and Publish Public', async () => {
		const calls: { url: string; method: string; body?: string }[] = [];
		const fetcher: NotionFetcher = async (url, init) => {
			const method = init?.method ?? 'GET';
			calls.push({
				url,
				method,
				body: typeof init?.body === 'string' ? init.body : undefined
			});
			if (url.includes('/databases/')) {
				return Response.json({ data_sources: [{ id: 'source-1' }] });
			}
			if (method === 'GET' && url.includes('/pages/')) {
				return Response.json({
					id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
					parent: { type: 'data_source_id', data_source_id: 'source-1' },
					properties: {
						'Start Time': { rich_text: [{ plain_text: '10.02' }] },
						'Private Note': { rich_text: [{ plain_text: 'Keep me.' }] }
					}
				});
			}
			if (method === 'PATCH') {
				return Response.json({ id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' });
			}
			return new Response('no', { status: 404 });
		};
		const saved = await updateFieldJournalEntry({
			fetcher,
			apiKey: 'secret',
			databaseId: 'db',
			fields: {
				pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
				miles: '4.25',
				weightLbs: '201.5',
				publishPublic: 'yes'
			}
		});
		expect(saved).toEqual({ ok: true });
		const patch = calls.find((call) => call.method === 'PATCH');
		expect(patch?.url).toContain('/pages/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
		expect(patch?.body).toContain('Miles Walked');
		expect(patch?.body).toContain('Weight Lbs');
		expect(patch?.body).toContain('Publish Public');
		expect(patch?.body).toContain('4.25');
		expect(patch?.body).toContain('201.5');
		expect(patch?.body).not.toContain('Start Time');
		expect(patch?.body).not.toContain('End Time');
		expect(patch?.body).not.toContain('Private Note');
		expect(patch?.body).not.toContain('Lunch');
		expect(calls.some((call) => call.method === 'POST')).toBe(false);
	});

	it('refuses a page outside the Carrier Log database', async () => {
		const fetcher: NotionFetcher = async (url, init) => {
			if (url.includes('/databases/')) {
				return Response.json({ data_sources: [{ id: 'source-1' }] });
			}
			if ((init?.method ?? 'GET') === 'GET' && url.includes('/pages/')) {
				return Response.json({
					parent: { type: 'data_source_id', data_source_id: 'other-source' }
				});
			}
			return Response.json({ id: 'x' });
		};
		const saved = await updateFieldJournalEntry({
			fetcher,
			apiKey: 'secret',
			databaseId: 'db',
			fields: {
				pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
				miles: '3',
				weightLbs: '',
				publishPublic: 'yes'
			}
		});
		expect(saved.ok).toBe(false);
	});
});

describe('tour create body publication', () => {
	it('omits blank miles and weight and can publish when asked', () => {
		const privateBody = tourEntryCreateBody(
			{ databaseId: 'db', dataSourceId: 'source-1' },
			{
				date: '2026-11-29',
				beginTour: '10.02',
				endTour: '15.71',
				lunchMinutes: 0,
				lunchStart: null,
				amazon: false,
				miles: null,
				weightLbs: null,
				publishPublic: false
			}
		);
		const properties = privateBody.properties as Record<string, unknown>;
		expect(properties['Publish Public']).toEqual({ checkbox: false });
		expect(properties).not.toHaveProperty('Miles Walked');
		expect(properties).not.toHaveProperty('Weight Lbs');

		const publicBody = tourEntryCreateBody(
			{ databaseId: 'db', dataSourceId: 'source-1' },
			{
				date: '2026-11-29',
				beginTour: '10.02',
				endTour: '15.71',
				lunchMinutes: 0,
				lunchStart: null,
				amazon: false,
				miles: 0,
				weightLbs: 205.2,
				publishPublic: true
			}
		);
		const published = publicBody.properties as Record<string, unknown>;
		expect(published['Publish Public']).toEqual({ checkbox: true });
		expect(published['Miles Walked']).toEqual({ number: 0 });
		expect(published['Weight Lbs']).toEqual({ number: 205.2 });
	});
});
