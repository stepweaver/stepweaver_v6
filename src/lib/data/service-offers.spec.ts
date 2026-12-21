import { describe, expect, it } from 'vitest';
import {
	getServiceOffer,
	readCampaign,
	SERVICE_OFFERS,
	serviceContactHref
} from './service-offers';
import { resolvePageMetadata } from '$lib/seo/metadata';
import { publicSitemapPaths } from '$lib/seo/site.server';

describe('service offers', () => {
	it('only resolves known service slugs and provides indexable metadata', () => {
		expect(getServiceOffer('unknown')).toBeUndefined();
		for (const offer of SERVICE_OFFERS) {
			const pathname = `/services/${offer.slug}`;
			expect(getServiceOffer(offer.slug)).toEqual(offer);
			expect(publicSitemapPaths()).toContain(pathname);
			const meta = resolvePageMetadata({ pathname, status: 200, data: {} });
			expect(meta.robots).toBeNull();
			expect(meta.canonical).toContain(pathname);
			expect(meta.description).toBe(offer.description);
		}
	});

	it('preserves bounded campaign labels and drops other query values', () => {
		const params = new URLSearchParams({
			utm_source: 'craigslist',
			utm_medium: 'classified',
			utm_campaign: 'ai-receptionist',
			email: 'person@example.com'
		});
		expect(serviceContactHref(SERVICE_OFFERS[0], params)).toBe(
			'/contact?intent=consult&service=ai-receptionist&utm_source=craigslist&utm_medium=classified&utm_campaign=ai-receptionist'
		);
	});

	it('rejects invalid campaign syntax, oversized values and URLs', () => {
		const params = new URLSearchParams({
			utm_source: 'bad@example.com',
			utm_medium: 'x'.repeat(81),
			utm_campaign: 'https://example.com'
		});
		expect(readCampaign((key) => params.get(key))).toEqual({});
	});
});
