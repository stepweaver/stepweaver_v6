import { writingRequestFromPlatform } from '$lib/server/env';
import { loadEditorialImageBySlug } from '$lib/server/writing/catalog';
import {
	createWritingImageResponse,
	writingImageNotFound,
	writingImageResult,
	writingImageUnavailable
} from '$lib/server/writing/editorial-image-response';
import type { RequestHandler } from './$types';

const RETRYABLE = new Set(['missing', 'expired', 'unavailable', 'invalid']);

function succeeded(response: Response): boolean {
	return response.status === 200 || response.status === 307;
}

export const GET: RequestHandler = async ({ params, platform, request, setHeaders }) => {
	try {
		const resolved = await loadEditorialImageBySlug(
			writingRequestFromPlatform(platform),
			params.slug
		);

		if (resolved.kind === 'unconfigured' || resolved.kind === 'unavailable') {
			setHeaders({ 'cache-control': 'no-store' });
			return writingImageUnavailable();
		}
		if (resolved.kind === 'missing' || resolved.kind === 'empty') {
			setHeaders({ 'cache-control': 'no-store' });
			return writingImageNotFound();
		}

		// Native Worker fetch for signed Notion files. Request-scoped SvelteKit fetch
		// is for same-origin resolution; outbound file hosts need platform fetch.
		let response = await createWritingImageResponse({
			editorial: resolved.editorial,
			requestUrl: request.url,
			fetchImpl: globalThis.fetch
		});
		if (succeeded(response)) return response;

		const outcome = writingImageResult(response);
		if (!RETRYABLE.has(outcome)) {
			setHeaders({ 'cache-control': 'no-store' });
			return response;
		}

		// Cached catalog may retain a stable path while the prior signed URL expired.
		// revalidate: true forces a fresh Notion catalog + page cover read.
		const again = await loadEditorialImageBySlug(
			{ ...writingRequestFromPlatform(platform), revalidate: true },
			params.slug
		);
		if (again.kind === 'unavailable' || again.kind === 'unconfigured') {
			setHeaders({ 'cache-control': 'no-store' });
			return writingImageUnavailable();
		}
		if (again.kind !== 'ready') {
			setHeaders({ 'cache-control': 'no-store' });
			return writingImageNotFound();
		}

		response = await createWritingImageResponse({
			editorial: again.editorial,
			requestUrl: request.url,
			fetchImpl: globalThis.fetch
		});
		if (succeeded(response)) return response;

		setHeaders({ 'cache-control': 'no-store' });
		const refreshed = writingImageResult(response);
		console.error('writing image route exhausted', {
			slug: params.slug,
			result: refreshed || 'unknown'
		});
		if (refreshed === 'expired' || refreshed === 'unavailable') return writingImageUnavailable();
		return writingImageNotFound();
	} catch (error) {
		console.error('writing image route failed', {
			slug: params.slug,
			errorType: error instanceof Error ? error.name : 'UnknownError'
		});
		setHeaders({ 'cache-control': 'no-store' });
		return writingImageUnavailable();
	}
};
