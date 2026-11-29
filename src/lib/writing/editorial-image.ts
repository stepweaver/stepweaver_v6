/**
 * Editorial artwork for a published writing note.
 *
 * Precedence (matches Notion extraction):
 * 1. Optional Cover Image / Cover / cover Files property
 * 2. Native Notion page cover
 *
 * Signed Notion file URLs are never treated as stable public addresses.
 */

export type ImageHosting = 'site' | 'notion-file' | 'external';

export type ClassifiedImage = {
	hosting: ImageHosting;
	url: string;
};

export type EditorialImage = ClassifiedImage & {
	alt: string;
};

const OWNED_IMAGE_HOSTS = new Set(['stepweaver.dev', 'www.stepweaver.dev']);
const IMAGE_FILE_RE = /\.(?:webp|png|jpe?g|gif|avif)$/i;
const SITE_IMAGE_PATH = /^\/images\/[A-Za-z0-9._-]+$/;
const WRITING_IMAGE_PATH = /^\/writing\/([a-z0-9]+(?:-[a-z0-9]+)*)\/image$/;

function cleanUrl(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function isIpLiteral(hostname: string): boolean {
	const host = hostname.replace(/^\[|\]$/g, '');
	if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return true;
	return host.includes(':');
}

function isBlockedHost(hostname: string): boolean {
	const host = String(hostname || '')
		.toLowerCase()
		.replace(/\.$/, '')
		.replace(/^\[|\]$/g, '');
	if (!host) return true;
	if (
		host === 'localhost' ||
		host.endsWith('.localhost') ||
		host.endsWith('.local') ||
		host === '0.0.0.0' ||
		host === '::1' ||
		host === 'metadata.google.internal'
	) {
		return true;
	}
	const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
	if (!match) return false;
	const parts = match.slice(1).map((part) => Number(part));
	if (parts.some((part) => part > 255)) return true;
	const [a, b] = parts;
	if (a === 0 || a === 10 || a === 127) return true;
	if (a === 169 && b === 254) return true;
	if (a === 172 && b >= 16 && b <= 31) return true;
	if (a === 192 && b === 168) return true;
	if (a === 100 && b >= 64 && b <= 127) return true;
	return false;
}

export function isAllowlistedNotionFileHost(hostname: string): boolean {
	const host = String(hostname || '')
		.toLowerCase()
		.replace(/\.$/, '');
	if (host === 'file.notion.so' || host === 'secure.notion-static.com') return true;
	return /^prod-files-secure\.s3(?:\.[a-z0-9-]+)?\.amazonaws\.com$/.test(host);
}

/** Same-origin static files the image endpoint may redirect to. */
export function safePublicImagePath(pathname: string): string | null {
	if (typeof pathname !== 'string') return null;
	if (!pathname.startsWith('/') || pathname.startsWith('//')) return null;
	if (pathname.includes('\\') || pathname.includes('\0')) return null;
	let decoded: string;
	try {
		decoded = decodeURIComponent(pathname);
	} catch {
		return null;
	}
	if (decoded.includes('..') || decoded.includes('\\') || decoded.includes('//')) return null;
	if (!SITE_IMAGE_PATH.test(decoded)) return null;
	if (!IMAGE_FILE_RE.test(decoded)) return null;
	return decoded;
}

/**
 * Exact Notion file URL the image endpoint may fetch.
 * Rejects every other address so the endpoint cannot be aimed at an arbitrary host.
 */
export function notionFileFetchUrl(value: string): string | null {
	let parsed: URL;
	try {
		parsed = new URL(String(value || ''));
	} catch {
		return null;
	}
	if (parsed.protocol !== 'https:') return null;
	if (parsed.username || parsed.password) return null;
	if (isBlockedHost(parsed.hostname) || isIpLiteral(parsed.hostname)) return null;
	if (!isAllowlistedNotionFileHost(parsed.hostname)) return null;
	parsed.hash = '';
	return parsed.toString();
}

export function classifyEditorialImageUrl(
	value: string | null | undefined
): ClassifiedImage | null {
	const raw = cleanUrl(value);
	if (!raw || raw.startsWith('//')) return null;
	if (raw.startsWith('/')) {
		if (raw.includes('?') || raw.includes('#') || raw.includes('\\')) return null;
		const path = safePublicImagePath(raw);
		return path ? { hosting: 'site', url: path } : null;
	}

	let parsed: URL;
	try {
		parsed = new URL(raw);
	} catch {
		return null;
	}
	if (parsed.username || parsed.password) return null;
	if (parsed.protocol !== 'https:') return null;
	if (isBlockedHost(parsed.hostname) || isIpLiteral(parsed.hostname)) return null;

	if (OWNED_IMAGE_HOSTS.has(parsed.hostname.toLowerCase())) {
		if (parsed.search || parsed.hash) return null;
		const path = safePublicImagePath(parsed.pathname);
		if (path) return { hosting: 'site', url: path };
	}

	const notionUrl = notionFileFetchUrl(parsed.toString());
	if (notionUrl) return { hosting: 'notion-file', url: notionUrl };

	if (
		parsed.searchParams.has('X-Amz-Signature') ||
		parsed.searchParams.has('X-Amz-Algorithm') ||
		parsed.searchParams.has('X-Amz-Credential')
	) {
		return null;
	}

	parsed.hash = '';
	return { hosting: 'external', url: parsed.toString() };
}

export function editorialAlt(title: string, caption = ''): string {
	const captionText = caption.replace(/\s+/g, ' ').trim();
	if (captionText) return captionText;
	const essay = title.replace(/\s+/g, ' ').trim();
	if (essay) return `Editorial image for ${essay}`;
	return 'Editorial image';
}

export function resolveEditorialImage(
	rawUrl: string | null | undefined,
	title = ''
): EditorialImage | null {
	const classified = classifyEditorialImageUrl(rawUrl);
	if (!classified) return null;
	return { ...classified, alt: editorialAlt(title) };
}

export function writingImagePath(slug: string): string {
	return `/writing/${slug}/image`;
}

export function isWritingImagePath(value: string | null | undefined): boolean {
	return WRITING_IMAGE_PATH.test(String(value || '').trim());
}

export function isWritingImageSlug(value: string | null | undefined): boolean {
	const key = String(value || '');
	if (key.length < 1 || key.length > 120) return false;
	if (key !== key.trim()) return false;
	return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key);
}

/** Public <img src> for a classified editorial image. Notion files use the stable endpoint. */
export function editorialDisplaySrc(editorial: EditorialImage | null, slug: string): string {
	if (!editorial?.url) return '';
	if (editorial.hosting === 'notion-file') return writingImagePath(slug);
	return editorial.url;
}

/** Same-origin share path when the article has artwork the endpoint can serve. */
export function editorialSharePath(editorial: EditorialImage | null, slug: string): string | null {
	if (!editorial?.url || !slug) return null;
	if (editorial.hosting === 'notion-file' || editorial.hosting === 'site') {
		return writingImagePath(slug);
	}
	return null;
}
