import { SERVICE_OFFERS } from '$lib/data/service-offers';
import {
	BUSINESS_DESCRIPTION,
	BUSINESS_SERVICE_AREAS,
	identity,
	PRIMARY_TITLE
} from '$lib/data/identity';
import { getPublicWorkCards, privateProjectSlugs } from '$lib/projects/publication';

import { absoluteSiteUrl, SITE_ORIGIN } from './origin';
import { SHARE_CARD } from './share-image';
export { SITE_ORIGIN } from './origin';

const SHARE_IMAGE = absoluteSiteUrl(SHARE_CARD.path);
const WEBSITE_ID = absoluteSiteUrl('/#website');
const ORGANIZATION_ID = absoluteSiteUrl('/#organization');
const PERSON_ID = absoluteSiteUrl('/#person');

/** Indexable routes. Holding pages and unimplemented tools stay out. */
export function publicSitemapPaths(): string[] {
	const paths = [
		'/',
		'/about',
		'/services',
		...SERVICE_OFFERS.map((offer) => `/services/${offer.slug}`),
		'/writing',
		'/field-journal',
		'/writing/rss.xml',
		'/resume',
		'/contact',
		'/terminal',
		'/dice-roller'
	];
	for (const project of getPublicWorkCards()) {
		paths.push(`/work/${project.slug}`);
	}
	return paths;
}

export function buildStructuredData() {
	return {
		website: {
			'@context': 'https://schema.org',
			'@type': 'WebSite',
			'@id': WEBSITE_ID,
			name: identity.brand,
			alternateName: identity.alternateName,
			url: absoluteSiteUrl('/'),
			description: BUSINESS_DESCRIPTION,
			image: SHARE_IMAGE,
			publisher: { '@id': ORGANIZATION_ID }
		},
		organization: {
			'@context': 'https://schema.org',
			'@type': 'Organization',
			'@id': ORGANIZATION_ID,
			name: identity.brand,
			alternateName: identity.alternateName,
			url: absoluteSiteUrl('/'),
			description: BUSINESS_DESCRIPTION,
			email: identity.email,
			areaServed: [...BUSINESS_SERVICE_AREAS],
			founder: { '@id': PERSON_ID }
		},
		person: {
			'@context': 'https://schema.org',
			'@type': 'Person',
			'@id': PERSON_ID,
			name: identity.name,
			jobTitle: PRIMARY_TITLE,
			url: SITE_ORIGIN,
			image: absoluteSiteUrl(identity.portrait),
			email: identity.email,
			worksFor: { '@id': ORGANIZATION_ID },
			sameAs: [identity.links.github]
		}
	};
}

/** Used by tests to prove project slugs are absent from public metadata. */
export function publicMetadataBlob(): string {
	return JSON.stringify({
		sitemap: publicSitemapPaths(),
		structured: buildStructuredData(),
		publicProjects: getPublicWorkCards()
	});
}

export { privateProjectSlugs };
