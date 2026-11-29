import {
	editorialSharePath,
	isWritingImagePath,
	resolveEditorialImage,
	type EditorialImage
} from '$lib/writing/editorial-image';

import { absoluteSiteUrl } from './origin';

/**
 * Measured from static/images/lambda-share.jpg.
 * The unit test reads the file and fails if these values drift.
 * Source artwork is the v5 homepage card (1536×1024), reframed to 1200×630.
 */
export const SHARE_CARD = {
	path: '/images/lambda-share.jpg',
	width: 1200,
	height: 630,
	type: 'image/jpeg',
	alt: 'Stephen Weaver — λstepweaver, a green pixel lambda above a terminal'
} as const;

const VERIFIED_SHARE_ASSETS: Record<string, typeof SHARE_CARD> = {
	[SHARE_CARD.path]: SHARE_CARD
};

/** Approximate card size for proxied editorial artwork whose pixels are not measured here. */
const EDITORIAL_SHARE = {
	width: 1200,
	height: 630,
	type: 'image/jpeg'
} as const;

export type ShareImage = {
	url: string;
	width: number;
	height: number;
	type: string;
	alt: string;
};

/** Local path of a share asset whose dimensions were measured. Remote URLs are never accepted. */
export function verifiedSharePath(cover: string | null | undefined): string | null {
	const candidate = cover?.trim() ?? '';
	if (!Object.prototype.hasOwnProperty.call(VERIFIED_SHARE_ASSETS, candidate)) return null;
	return candidate;
}

function brandedShareImage(): ShareImage {
	return {
		url: absoluteSiteUrl(SHARE_CARD.path),
		width: SHARE_CARD.width,
		height: SHARE_CARD.height,
		type: SHARE_CARD.type,
		alt: SHARE_CARD.alt
	};
}

/**
 * Social cards use a measured static image by default.
 * Article covers that the writing image endpoint can serve use a stable same-origin path.
 * Signed Notion URLs and other remotes are never accepted as og:image targets.
 */
export function shareImageFor(cover: string | null | undefined): ShareImage {
	const path = verifiedSharePath(cover) ?? SHARE_CARD.path;
	const asset = VERIFIED_SHARE_ASSETS[path] ?? SHARE_CARD;
	return {
		url: absoluteSiteUrl(asset.path),
		width: asset.width,
		height: asset.height,
		type: asset.type,
		alt: asset.alt
	};
}

/**
 * Article social image from the public cover field (already rewritten for Notion files).
 */
export function articleShareImage(post: {
	slug: string;
	title: string;
	cover: string;
}): ShareImage {
	const cover = post.cover?.trim() ?? '';
	if (!cover) return brandedShareImage();

	if (isWritingImagePath(cover)) {
		return {
			url: absoluteSiteUrl(cover),
			width: EDITORIAL_SHARE.width,
			height: EDITORIAL_SHARE.height,
			type: EDITORIAL_SHARE.type,
			alt: `Editorial image for ${post.title}`
		};
	}

	const editorial: EditorialImage | null = resolveEditorialImage(cover, post.title);
	const path = editorialSharePath(editorial, post.slug);
	if (path) {
		return {
			url: absoluteSiteUrl(path),
			width: EDITORIAL_SHARE.width,
			height: EDITORIAL_SHARE.height,
			type: EDITORIAL_SHARE.type,
			alt: editorial?.alt || `Editorial image for ${post.title}`
		};
	}

	return shareImageFor(cover);
}
