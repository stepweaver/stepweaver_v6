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

export const GET: RequestHandler = async ({ params, platform, request, setHeaders, fetch }) => {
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

		let response = await createWritingImageResponse({
			editorial: resolved.editorial,
			requestUrl: request.url,
			fetchImpl: fetch
		});
		if (succeeded(response)) return response;

		const outcome = writingImageResult(response);
		if (!RETRYABLE.has(outcome)) {
			setHeaders({ 'cache-control': 'no-store' });
			return response;
		}

		// Cached catalog may retain a stable path while the prior signed URL expired.
		// loadEditorialImageBySlug already refreshes Notion for stable paths; a second
		// attempt covers a transient upstream failure on the first proxy fetch.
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
			fetchImpl: fetch
		});
		if (succeeded(response)) return response;

		setHeaders({ 'cache-control': 'no-store' });
		const refreshed = writingImageResult(response);
		if (refreshed === 'expired' || refreshed === 'unavailable') return writingImageUnavailable();
		return writingImageNotFound();
	} catch {
		console.error('writing image route failed');
		setHeaders({ 'cache-control': 'no-store' });
		return writingImageUnavailable();
	}
};
