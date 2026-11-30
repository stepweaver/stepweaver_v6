import { describe, expect, it } from 'vitest';
import type { NotionFetcher } from '$lib/server/writing/notion';
import {
	parsePrivateNoteForm,
	PRIVATE_NOTE_MAX,
	updatePrivateNote
} from './note-write';

describe('private note form', () => {
	it('accepts an empty note and a Notion page id', () => {
		const parsed = parsePrivateNoteForm({
			pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
			note: '',
			week: '2026-11-28'
		});
		expect(parsed).toEqual({
			ok: true,
			pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
			note: '',
			week: '2026-11-28'
		});
	});

	it('rejects oversized notes and bad page ids', () => {
		expect(
			parsePrivateNoteForm({
				pageId: 'not-a-page',
				note: 'x'
			}).ok
		).toBe(false);
		expect(
			parsePrivateNoteForm({
				pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
				note: 'x'.repeat(PRIVATE_NOTE_MAX + 1)
			}).ok
		).toBe(false);
	});
});

describe('private note patch', () => {
	it('patches Private Note on an existing Carrier Log page', async () => {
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
					parent: { type: 'data_source_id', data_source_id: 'source-1' }
				});
			}
			if (method === 'PATCH') {
				return Response.json({ id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' });
			}
			return new Response('no', { status: 404 });
		};
		const saved = await updatePrivateNote({
			fetcher,
			apiKey: 'secret',
			databaseId: 'db',
			fields: {
				pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
				note: 'Synthetic updated note.'
			}
		});
		expect(saved).toEqual({ ok: true });
		const patch = calls.find((call) => call.method === 'PATCH');
		expect(patch?.url).toContain('/pages/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
		expect(patch?.body).toContain('Private Note');
		expect(patch?.body).toContain('Synthetic updated note.');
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
		const saved = await updatePrivateNote({
			fetcher,
			apiKey: 'secret',
			databaseId: 'db',
			fields: {
				pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
				note: 'should not save'
			}
		});
		expect(saved.ok).toBe(false);
	});
});
