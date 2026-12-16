import { describe, expect, it, vi } from 'vitest';
import {
	editorialCacheKey,
	readEditorialImage,
	storeEditorialImage
} from './editorial-image-cache';

const origin = 'https://www.stepweaver.dev/writing/essay/image';
const post = { id: 'page-id', revisedAt: '2026-12-15T12:00:00Z' };
const key = editorialCacheKey(origin, 'database-id', post)!;

function image() {
	return new Response(new Uint8Array([1, 2, 3]), {
		headers: {
			'Content-Type': 'image/webp',
			'Cache-Control': 'public, max-age=300, s-maxage=300',
			'X-Writing-Image-Result': 'ok',
			'X-Content-Type-Options': 'nosniff'
		}
	});
}

describe('editorial image byte cache', () => {
	it('keys by database, page and full revision, ignoring visitor query parameters', () => {
		expect(editorialCacheKey(origin + '?url=untrusted', 'database-id', post)?.url).toBe(key.url);
		expect(
			editorialCacheKey(origin, 'database-id', {
				...post,
				revisedAt: '2026-12-15T12:01:00Z'
			})?.url
		).not.toBe(key.url);
		expect(editorialCacheKey(origin, 'other-db', post)?.url).not.toBe(key.url);
		expect(editorialCacheKey(origin, 'database-id', { ...post, id: 'other' })?.url).not.toBe(
			key.url
		);
		expect(editorialCacheKey(origin, undefined, post)).toBeUndefined();
	});

	it('stores validated bytes longer internally without extending public freshness', async () => {
		const entries = new Map<string, Response>();
		const cache = {
			match: vi.fn(async (request: RequestInfo | URL) =>
				entries.get((request as Request).url)?.clone()
			),
			put: vi.fn(async (request: RequestInfo | URL, response: Response) => {
				entries.set((request as Request).url, response);
			})
		};
		const original = image();
		await storeEditorialImage(cache, key, original);
		expect(entries.get(key.url)?.headers.get('cache-control')).toBe('public, max-age=86400');
		expect(await original.arrayBuffer()).toEqual(new Uint8Array([1, 2, 3]).buffer);

		const hit = await readEditorialImage(cache, key);
		expect(hit?.headers.get('x-writing-image-cache')).toBe('HIT');
		expect(hit?.headers.get('cache-control')).toBe('public, max-age=300, s-maxage=300');
		expect(hit?.headers.get('x-content-type-options')).toBe('nosniff');
		expect(await hit?.arrayBuffer()).toEqual(new Uint8Array([1, 2, 3]).buffer);
		const next = editorialCacheKey(origin, 'database-id', { ...post, revisedAt: 'new' });
		expect(await readEditorialImage(cache, next)).toBeUndefined();
	});

	it('does not store failures or redirects, and tolerates cache outages', async () => {
		const cache = {
			match: vi.fn(async () => {
				throw new Error('cache unavailable');
			}),
			put: vi.fn(async () => {
				throw new Error('cache unavailable');
			})
		};
		await storeEditorialImage(cache, key, new Response(null, { status: 503 }));
		await storeEditorialImage(cache, key, new Response(null, { status: 307 }));
		expect(cache.put).not.toHaveBeenCalled();
		expect(await readEditorialImage(cache, key)).toBeUndefined();
		await expect(storeEditorialImage(cache, key, image())).resolves.toBeUndefined();
	});
});
