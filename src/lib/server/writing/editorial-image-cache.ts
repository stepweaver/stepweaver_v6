import type { WritingEntry } from '$lib/writing/types';

const CACHE_NAME = 'writing-editorial-v1';
const INTERNAL_TTL = 86_400;
const PUBLIC_POLICY = 'public, max-age=300, s-maxage=300';

type CoverIdentity = Pick<WritingEntry, 'id' | 'revisedAt'>;
type ImageCache = Pick<Cache, 'match' | 'put'>;

/** Internal named cache only; never expose this key as a public asset URL. */
export function editorialCacheKey(
	requestUrl: string,
	databaseId: string | undefined,
	post: CoverIdentity
): Request | undefined {
	if (!databaseId?.trim() || !post.id || !post.revisedAt) return undefined;
	const url = new URL('/__internal/editorial-image/v1', requestUrl);
	url.searchParams.set('database', databaseId.trim());
	url.searchParams.set('page', post.id);
	url.searchParams.set('revision', post.revisedAt);
	return new Request(url.toString());
}

export async function openEditorialImageCache(): Promise<ImageCache | undefined> {
	try {
		return await globalThis.caches?.open(CACHE_NAME);
	} catch {
		return undefined;
	}
}

function successfulImage(response: Response): boolean {
	return (
		response.status === 200 &&
		response.headers.get('x-writing-image-result') === 'ok' &&
		Boolean(response.headers.get('content-type')?.startsWith('image/'))
	);
}

/** Caller must authorize the current publication and revision before reading. */
export async function readEditorialImage(
	cache: ImageCache | undefined,
	key: Request | undefined
): Promise<Response | undefined> {
	if (!cache || !key) return undefined;
	try {
		const hit = await cache.match(key);
		if (!hit || !successfulImage(hit)) return undefined;
		const headers = new Headers(hit.headers);
		headers.set('Cache-Control', PUBLIC_POLICY);
		headers.delete('Age');
		headers.delete('Expires');
		headers.set('X-Writing-Image-Cache', 'HIT');
		return new Response(hit.body, { status: 200, headers });
	} catch {
		return undefined;
	}
}

/** Store only validated proxy bytes, not redirects or failed upstream responses. */
export async function storeEditorialImage(
	cache: ImageCache | undefined,
	key: Request | undefined,
	response: Response
): Promise<void> {
	if (!cache || !key || !successfulImage(response)) return;
	try {
		const copy = response.clone();
		const headers = new Headers(copy.headers);
		headers.set('Cache-Control', `public, max-age=${INTERNAL_TTL}`);
		await cache.put(key, new Response(copy.body, { status: 200, headers }));
	} catch {
		// Cache availability must not determine whether the image can render.
	}
}
