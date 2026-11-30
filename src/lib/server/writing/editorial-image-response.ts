import {
	notionFileFetchUrl,
	safePublicImagePath,
	type EditorialImage
} from '$lib/writing/editorial-image';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_REDIRECTS = 3;
/** One deadline for redirects plus body consumption. Not reset per hop. */
const PROXY_DEADLINE_MS = 8_000;
const IMAGE_TYPES = new Set([
	'image/jpeg',
	'image/png',
	'image/gif',
	'image/webp',
	'image/avif',
	'image/svg+xml'
]);

export function writingImageNotFound(): Response {
	return new Response('Not found', {
		status: 404,
		headers: {
			'Cache-Control': 'no-store',
			'X-Content-Type-Options': 'nosniff',
			'X-Writing-Image-Result': 'missing'
		}
	});
}

/** A failed file read. Not a confirmation that the note has no image. */
export function writingImageUnavailable(): Response {
	return new Response('Image temporarily unavailable', {
		status: 503,
		headers: {
			'Cache-Control': 'no-store',
			'Retry-After': '60',
			'X-Content-Type-Options': 'nosniff',
			'X-Writing-Image-Result': 'unavailable'
		}
	});
}

export function writingImageResult(response: Response): string {
	return String(response.headers.get('x-writing-image-result') || '');
}

export function planWritingImageDelivery(
	editorial: EditorialImage | null | undefined
): { action: 'none' } | { action: 'redirect'; path: string } | { action: 'proxy'; url: string } {
	if (!editorial?.url) return { action: 'none' };
	if (editorial.hosting === 'site') {
		const path = safePublicImagePath(editorial.url);
		if (!path) return { action: 'none' };
		return { action: 'redirect', path };
	}
	if (editorial.hosting === 'notion-file') {
		const url = notionFileFetchUrl(editorial.url);
		if (!url) return { action: 'none' };
		return { action: 'proxy', url };
	}
	return { action: 'none' };
}

function imageContentType(value: string | null): string {
	const type = String(value || '')
		.split(';')[0]
		.trim()
		.toLowerCase();
	return IMAGE_TYPES.has(type) ? type : '';
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
	let text = '';
	for (let index = start; index < end; index += 1) text += String.fromCharCode(bytes[index]!);
	return text;
}

function safeEditorialSvg(bytes: Uint8Array): boolean {
	let text: string;
	try {
		text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		return false;
	}
	const start = text.replace(/^\uFEFF/, '').trimStart();
	if (!/^<\?xml\b|^<svg\b/i.test(start)) return false;
	if (!/<svg[\s>]/i.test(start.slice(0, 512))) return false;
	if (
		/<\s*(?:script|foreignobject|iframe|embed|object|handler)\b|javascript\s*:|<\s*!entity\b|\bon[a-z]+\s*=|@import\b|expression\s*\(/i.test(
			text
		)
	) {
		return false;
	}
	if (/url\(\s*(?!#)/i.test(text)) return false;
	if (/(?:href|xlink:href)\s*=\s*["'](?!#)/i.test(text)) return false;
	return true;
}

function imageMagicMatches(type: string, bytes: Uint8Array): boolean {
	if (!bytes || bytes.length < 12) return false;
	if (type === 'image/svg+xml') return safeEditorialSvg(bytes);
	if (type === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
	if (type === 'image/png') {
		return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
	}
	if (type === 'image/gif') return ascii(bytes, 0, 3) === 'GIF';
	if (type === 'image/webp') return ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP';
	if (type === 'image/avif') return ascii(bytes, 4, 8) === 'ftyp';
	return false;
}

async function cancelReader(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
	try {
		await reader.cancel();
	} catch {
		/* Best-effort stream cleanup. */
	}
}

async function readLimitedBody(
	response: Response,
	deadline: AbortSignal
): Promise<Uint8Array | null> {
	if (deadline.aborted) {
		try {
			await response.body?.cancel();
		} catch {
			/* Deadline already closed the upstream. */
		}
		return null;
	}
	if (!response.body?.getReader) {
		const buffer = await response.arrayBuffer();
		if (deadline.aborted) return null;
		if (buffer.byteLength < 12 || buffer.byteLength > MAX_IMAGE_BYTES) return null;
		return new Uint8Array(buffer);
	}
	const reader = response.body.getReader();
	const onAbort = () => {
		void cancelReader(reader);
	};
	deadline.addEventListener('abort', onAbort, { once: true });
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		while (true) {
			if (deadline.aborted) {
				await cancelReader(reader);
				return null;
			}
			const { done, value } = await reader.read();
			if (done) break;
			total += value.byteLength;
			if (total > MAX_IMAGE_BYTES) {
				await cancelReader(reader);
				return null;
			}
			chunks.push(value);
		}
	} catch {
		await cancelReader(reader);
		return null;
	} finally {
		deadline.removeEventListener('abort', onAbort);
	}
	if (deadline.aborted || total < 12) return null;
	const bytes = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return bytes;
}

function fileFailure(status: number): 'expired' | 'unavailable' {
	if (status === 400 || status === 401 || status === 403 || status === 404) return 'expired';
	return 'unavailable';
}

function hostOf(url: string): string {
	try {
		return new URL(url).hostname;
	} catch {
		return 'invalid';
	}
}

function logEditorialFetch(detail: {
	reason: string;
	status?: number;
	host?: string;
	errorType?: string;
}): void {
	console.error('writing editorial file fetch', detail);
}

function isRedirectStatus(status: number): boolean {
	return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

/**
 * Resolve one hop. Relative Location values are resolved against the prior URL.
 * Only allowlisted Notion file hosts may be followed.
 */
export function resolveAllowlistedRedirect(
	currentUrl: string,
	locationHeader: string | null
): string | null {
	const location = String(locationHeader || '').trim();
	if (!location) return null;
	let absolute: string;
	try {
		absolute = new URL(location, currentUrl).toString();
	} catch {
		return null;
	}
	return notionFileFetchUrl(absolute);
}

export type NotionFileFetchResult =
	| { ok: true; type: string; bytes: Uint8Array }
	| { ok: false; reason: 'rejected' | 'expired' | 'unavailable' | 'invalid' };

/**
 * Fetches one allowlisted Notion file.
 * reason expired: the signed URL was rejected and should be refreshed.
 * reason unavailable: the file host failed temporarily.
 * reason invalid: the bytes were not an allowed image.
 * reason rejected: the URL failed the allowlist before any request.
 *
 * Workers reject `redirect: 'error'` before the request is sent. Use `manual`
 * and follow only allowlisted Location targets so a 3xx still fails closed.
 * One AbortSignal covers every redirect hop and body read.
 */
export async function fetchNotionEditorialFile(
	url: string,
	fetchImpl: typeof fetch = fetch,
	options: { signal?: AbortSignal; timeoutMs?: number } = {}
): Promise<NotionFileFetchResult> {
	let target = notionFileFetchUrl(url);
	if (!target) return { ok: false, reason: 'rejected' };

	const deadline = options.signal ?? AbortSignal.timeout(options.timeoutMs ?? PROXY_DEADLINE_MS);

	for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
		if (deadline.aborted) {
			logEditorialFetch({
				reason: 'unavailable',
				host: hostOf(target),
				errorType: 'TimeoutError'
			});
			return { ok: false, reason: 'unavailable' };
		}
		let response: Response;
		try {
			response = await fetchImpl(target, {
				redirect: 'manual',
				headers: {
					Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,image/svg+xml'
				},
				signal: deadline
			});
		} catch (error) {
			logEditorialFetch({
				reason: 'unavailable',
				host: hostOf(target),
				errorType: error instanceof Error ? error.name : 'UnknownError'
			});
			return { ok: false, reason: 'unavailable' };
		}

		if (isRedirectStatus(response.status)) {
			const next = resolveAllowlistedRedirect(target, response.headers.get('Location'));
			if (!next) {
				logEditorialFetch({
					reason: 'rejected',
					status: response.status,
					host: hostOf(target)
				});
				return { ok: false, reason: 'rejected' };
			}
			target = next;
			continue;
		}

		if (!response?.ok) {
			const reason = fileFailure(response.status);
			logEditorialFetch({ reason, status: response.status, host: hostOf(target) });
			return { ok: false, reason };
		}

		const declared = Number(response.headers.get('content-length') || 0);
		if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) {
			logEditorialFetch({ reason: 'invalid', status: response.status, host: hostOf(target) });
			return { ok: false, reason: 'invalid' };
		}
		const type = imageContentType(response.headers.get('content-type'));
		if (!type) {
			logEditorialFetch({ reason: 'invalid', status: response.status, host: hostOf(target) });
			return { ok: false, reason: 'invalid' };
		}
		const bytes = await readLimitedBody(response, deadline);
		if (!bytes) {
			const reason = deadline.aborted ? 'unavailable' : 'invalid';
			logEditorialFetch({
				reason,
				status: response.status,
				host: hostOf(target),
				...(deadline.aborted ? { errorType: 'TimeoutError' } : {})
			});
			return { ok: false, reason };
		}
		if (!imageMagicMatches(type, bytes)) {
			logEditorialFetch({ reason: 'invalid', status: response.status, host: hostOf(target) });
			return { ok: false, reason: 'invalid' };
		}
		return { ok: true, type, bytes };
	}

	logEditorialFetch({ reason: 'unavailable', host: hostOf(target) });
	return { ok: false, reason: 'unavailable' };
}

function withImageResult(response: Response, result: string): Response {
	const headers = new Headers(response.headers);
	headers.set('X-Writing-Image-Result', result);
	return new Response(response.body, { status: response.status, headers });
}

export async function createWritingImageResponse(options: {
	editorial: EditorialImage | null | undefined;
	requestUrl: string;
	fetchImpl?: typeof fetch;
}): Promise<Response> {
	const plan = planWritingImageDelivery(options.editorial);
	if (plan.action === 'redirect') {
		const location = new URL(plan.path, options.requestUrl).toString();
		return new Response(null, {
			status: 307,
			headers: {
				Location: location,
				'Cache-Control': 'public, max-age=300',
				'X-Content-Type-Options': 'nosniff',
				'X-Writing-Image-Result': 'redirect'
			}
		});
	}
	if (plan.action !== 'proxy') return writingImageNotFound();

	const image = await fetchNotionEditorialFile(plan.url, options.fetchImpl ?? fetch);
	if (!image.ok) {
		const failure = writingImageNotFound();
		const result =
			image.reason === 'expired' || image.reason === 'unavailable' ? image.reason : 'missing';
		return withImageResult(failure, result);
	}
	const body = Uint8Array.from(image.bytes);
	return new Response(body, {
		status: 200,
		headers: {
			'Content-Type': image.type,
			'Content-Length': String(body.byteLength),
			'Cache-Control': 'public, max-age=300, s-maxage=300',
			'Content-Disposition': 'inline',
			'X-Content-Type-Options': 'nosniff',
			'X-Writing-Image-Result': 'ok',
			...(image.type === 'image/svg+xml'
				? { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }
				: {})
		}
	});
}
