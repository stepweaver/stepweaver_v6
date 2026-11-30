import { describe, expect, it, vi } from 'vitest';
import {
	createWritingImageResponse,
	fetchNotionEditorialFile,
	planWritingImageDelivery,
	resolveAllowlistedRedirect
} from './editorial-image-response';

const NOTION_FILE =
	'https://prod-files-secure.s3.us-west-2.amazonaws.com/workspace/essay.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=abc';

const FILE_NOTION =
	'https://file.notion.so/f/f/workspace/essay.png?table=block&id=1&spaceId=2&expirationTimestamp=3&signature=abc';

const PNG = Uint8Array.from(
	Buffer.from(
		'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
		'base64'
	)
);

function imageResponse(
	bytes: Uint8Array,
	{
		type = 'image/png',
		status = 200,
		contentLength
	}: { type?: string; status?: number; contentLength?: number } = {}
) {
	return new Response(Uint8Array.from(bytes), {
		status,
		headers: {
			'Content-Type': type,
			...(contentLength ? { 'Content-Length': String(contentLength) } : {})
		}
	});
}

describe('writing image response', () => {
	it('proxies only an allowlisted Notion file and ignores query-string targeting', async () => {
		const fetchImpl = vi.fn<typeof fetch>(async () => imageResponse(PNG));
		const response = await createWritingImageResponse({
			editorial: {
				hosting: 'notion-file',
				url: NOTION_FILE,
				alt: 'Essay image'
			},
			requestUrl:
				'https://www.stepweaver.dev/writing/essay/image?url=https://evil.example/steal.png',
			fetchImpl
		});

		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('image/png');
		expect(response.headers.get('x-content-type-options')).toBe('nosniff');
		expect(fetchImpl).toHaveBeenCalledTimes(1);
		const [calledUrl, calledInit] = fetchImpl.mock.calls[0] ?? [];
		expect(calledUrl).toBe(NOTION_FILE);
		// Workers reject redirect:'error' before the request is sent.
		expect(calledInit).toMatchObject({ redirect: 'manual' });
		expect(String(calledUrl)).not.toContain('evil.example');
	});

	it('follows an allowlisted Notion redirect and rejects unauthorized Location targets', async () => {
		const fetchImpl = vi.fn<typeof fetch>(async (input) => {
			const url = String(input);
			if (url.startsWith('https://file.notion.so/')) {
				return new Response(null, {
					status: 302,
					headers: { Location: NOTION_FILE }
				});
			}
			return imageResponse(PNG);
		});

		const ok = await fetchNotionEditorialFile(FILE_NOTION, fetchImpl);
		expect(ok).toEqual({ ok: true, type: 'image/png', bytes: expect.any(Uint8Array) });
		expect(fetchImpl).toHaveBeenCalledTimes(2);
		expect(fetchImpl.mock.calls[0]?.[1]).toMatchObject({ redirect: 'manual' });
		expect(String(fetchImpl.mock.calls[1]?.[0])).toBe(NOTION_FILE);

		const blocked = await fetchNotionEditorialFile(
			FILE_NOTION,
			async () =>
				new Response(null, {
					status: 302,
					headers: { Location: 'https://evil.example/steal.png' }
				})
		);
		expect(blocked).toEqual({ ok: false, reason: 'rejected' });

		expect(resolveAllowlistedRedirect(FILE_NOTION, 'https://evil.example/steal.png')).toBeNull();
		expect(resolveAllowlistedRedirect(FILE_NOTION, NOTION_FILE)).toBe(NOTION_FILE);
	});

	it('does not fetch external, private, or non-image URLs', async () => {
		const fetchImpl = vi.fn();
		const cases = [
			{ hosting: 'external' as const, url: 'https://cdn.example/essay.jpg', alt: '' },
			{ hosting: 'notion-file' as const, url: 'https://evil.example/image.png', alt: '' },
			{ hosting: 'notion-file' as const, url: 'http://169.254.169.254/latest/meta-data', alt: '' },
			{
				hosting: 'notion-file' as const,
				url: 'https://user:pass@prod-files-secure.s3.us-west-2.amazonaws.com/a.png',
				alt: ''
			},
			null
		];

		for (const editorial of cases) {
			const response = await createWritingImageResponse({
				editorial,
				requestUrl: 'https://www.stepweaver.dev/writing/essay/image',
				fetchImpl
			});
			expect(response.status).toBe(404);
		}
		expect(fetchImpl).not.toHaveBeenCalled();
		expect(
			planWritingImageDelivery({
				hosting: 'external',
				url: 'https://cdn.example/essay.jpg',
				alt: ''
			})
		).toEqual({ action: 'none' });
	});

	it('redirects a same-origin editorial file without fetching it', async () => {
		const fetchImpl = vi.fn();
		const response = await createWritingImageResponse({
			editorial: {
				hosting: 'site',
				url: '/images/lambda_stepweaver.png',
				alt: 'Mark'
			},
			requestUrl: 'https://www.stepweaver.dev/writing/essay/image',
			fetchImpl
		});

		expect(response.status).toBe(307);
		expect(response.headers.get('location')).toBe(
			'https://www.stepweaver.dev/images/lambda_stepweaver.png'
		);
		expect(fetchImpl).not.toHaveBeenCalled();
	});

	it('rejects expired responses, non-images, and oversized payloads', async () => {
		const expired = await fetchNotionEditorialFile(NOTION_FILE, async () =>
			imageResponse(PNG, { status: 403 })
		);
		expect(expired).toEqual({ ok: false, reason: 'expired' });

		const expiredDelivery = await createWritingImageResponse({
			editorial: { hosting: 'notion-file', url: NOTION_FILE, alt: '' },
			requestUrl: 'https://www.stepweaver.dev/writing/essay/image',
			fetchImpl: async () => imageResponse(PNG, { status: 403 })
		});
		expect(expiredDelivery.status).toBe(404);
		expect(expiredDelivery.headers.get('x-writing-image-result')).toBe('expired');
		expect(expiredDelivery.headers.get('cache-control')).toContain('no-store');

		const html = await fetchNotionEditorialFile(NOTION_FILE, async () =>
			imageResponse(new TextEncoder().encode('<html></html>'), { type: 'text/html' })
		);
		expect(html).toEqual({ ok: false, reason: 'invalid' });

		const svgMismatch = await fetchNotionEditorialFile(NOTION_FILE, async () =>
			imageResponse(PNG, { type: 'image/svg+xml' })
		);
		expect(svgMismatch).toEqual({ ok: false, reason: 'invalid' });

		const oversized = await fetchNotionEditorialFile(NOTION_FILE, async () =>
			imageResponse(PNG, { contentLength: 9 * 1024 * 1024 })
		);
		expect(oversized).toEqual({ ok: false, reason: 'invalid' });
	});

	it('treats a Worker fetch throw as unavailable without leaking the signed URL', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const failed = await fetchNotionEditorialFile(NOTION_FILE, async () => {
			throw new TypeError('Redirect mode error is not supported');
		});
		expect(failed).toEqual({ ok: false, reason: 'unavailable' });
		expect(error).toHaveBeenCalledWith(
			'writing editorial file fetch',
			expect.objectContaining({
				reason: 'unavailable',
				host: 'prod-files-secure.s3.us-west-2.amazonaws.com',
				errorType: 'TypeError'
			})
		);
		const logged = JSON.stringify(error.mock.calls);
		expect(logged).not.toContain('X-Amz-Signature');
		expect(logged).not.toContain('Signature=abc');
		error.mockRestore();
	});

	it('uses one deadline across redirect hops and body consumption', async () => {
		const controller = new AbortController();
		const signals: AbortSignal[] = [];
		const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
			signals.push(init?.signal as AbortSignal);
			const url = String(input);
			if (url.startsWith('https://file.notion.so/')) {
				return new Response(null, {
					status: 302,
					headers: { Location: NOTION_FILE }
				});
			}
			controller.abort();
			return imageResponse(PNG);
		});

		const result = await fetchNotionEditorialFile(FILE_NOTION, fetchImpl, {
			signal: controller.signal
		});
		expect(result).toEqual({ ok: false, reason: 'unavailable' });
		expect(fetchImpl).toHaveBeenCalledTimes(2);
		expect(signals).toHaveLength(2);
		expect(signals[0]).toBe(signals[1]);
		expect(signals[0]?.aborted).toBe(true);
	});
});
