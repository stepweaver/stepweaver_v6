import { describe, expect, it } from 'vitest';
import { toWritingEntries, type RawWritingPage } from './entries';
import {
	classifyEditorialImageUrl,
	editorialDisplaySrc,
	editorialSharePath,
	isAllowlistedNotionFileHost,
	isWritingImagePath,
	isWritingImageSlug,
	notionFileFetchUrl,
	resolveEditorialImage,
	safePublicImagePath
} from './editorial-image';

const SIGNED =
	'https://prod-files-secure.s3.us-west-2.amazonaws.com/note/image.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=abc123&X-Amz-Expires=3600';

describe('editorial image classification', () => {
	it('accepts local images, Notion files, and plain external https', () => {
		expect(classifyEditorialImageUrl('/images/lambda_stepweaver.png')).toEqual({
			hosting: 'site',
			url: '/images/lambda_stepweaver.png'
		});
		expect(classifyEditorialImageUrl(SIGNED)).toEqual({ hosting: 'notion-file', url: SIGNED });
		expect(classifyEditorialImageUrl('https://cdn.example.com/a.png')).toEqual({
			hosting: 'external',
			url: 'https://cdn.example.com/a.png'
		});
	});

	it('rejects traversal, private hosts, and non-Notion signed URLs', () => {
		expect(safePublicImagePath('/images/../secret.png')).toBeNull();
		expect(classifyEditorialImageUrl('/images/../secret.png')).toBeNull();
		expect(classifyEditorialImageUrl('http://example.com/a.png')).toBeNull();
		expect(classifyEditorialImageUrl('https://127.0.0.1/a.png')).toBeNull();
		expect(
			classifyEditorialImageUrl(
				'https://evil-bucket.s3.us-west-2.amazonaws.com/x?X-Amz-Signature=abc'
			)
		).toBeNull();
		expect(notionFileFetchUrl('https://evil.example/image.png')).toBeNull();
		expect(notionFileFetchUrl('https://user:pass@file.notion.so/a.png')).toBeNull();
		expect(isAllowlistedNotionFileHost('file.notion.so')).toBe(true);
		expect(isAllowlistedNotionFileHost('evil.example')).toBe(false);
	});

	it('rewrites Notion covers to the stable path and leaves site covers alone', () => {
		const pages: RawWritingPage[] = [
			{
				id: 'notion-cover',
				title: 'The Stalemate',
				status: 'Published',
				excerpt: 'Covered.',
				cover: SIGNED,
				tags: [],
				slugProperty: 'the-stalemate',
				created: '2026-01-01',
				edited: '2026-01-01'
			},
			{
				id: 'site-cover',
				title: 'Local art',
				status: 'Published',
				excerpt: 'Local.',
				cover: '/images/lambda_stepweaver.png',
				tags: [],
				slugProperty: '',
				created: '2026-01-02',
				edited: '2026-01-02'
			},
			{
				id: 'no-cover',
				title: 'Text only',
				status: 'Published',
				excerpt: 'None.',
				tags: [],
				slugProperty: '',
				created: '2026-01-03',
				edited: '2026-01-03'
			}
		];
		const posts = toWritingEntries(pages);

		const notion = posts.find((post) => post.slug === 'the-stalemate');
		const site = posts.find((post) => post.slug === 'local-art');
		const plain = posts.find((post) => post.slug === 'text-only');
		expect(notion?.cover).toBe('/writing/the-stalemate/image');
		expect(site?.cover).toBe('/images/lambda_stepweaver.png');
		expect(plain?.cover).toBe('');
		expect(notion?.cover).not.toContain('X-Amz-Signature');
	});

	it('builds display and share helpers from a classified image', () => {
		const notion = resolveEditorialImage(SIGNED, 'The Stalemate');
		expect(editorialDisplaySrc(notion, 'the-stalemate')).toBe('/writing/the-stalemate/image');
		expect(editorialSharePath(notion, 'the-stalemate')).toBe('/writing/the-stalemate/image');

		const site = resolveEditorialImage('/images/lambda_stepweaver.png', 'Local');
		expect(editorialDisplaySrc(site, 'local')).toBe('/images/lambda_stepweaver.png');
		expect(editorialSharePath(site, 'local')).toBe('/writing/local/image');

		expect(resolveEditorialImage('')).toBeNull();
		expect(isWritingImageSlug('the-stalemate')).toBe(true);
		expect(isWritingImageSlug('../etc')).toBe(false);
		expect(isWritingImageSlug('UPPER')).toBe(false);
		expect(isWritingImagePath('/writing/the-stalemate/image')).toBe(true);
		expect(isWritingImagePath('/images/lambda_stepweaver.png')).toBe(false);
	});
});
