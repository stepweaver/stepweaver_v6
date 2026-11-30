import { absoluteSiteUrl, SITE_ORIGIN } from '$lib/seo/origin';

export const PWA_BACKGROUND_COLOR = '#14191f';
export const PWA_THEME_COLOR = '#14191f';

export type PwaAppKey = 'dice-roller' | 'lambda-terminal' | 'carrier-payroll';

export type PwaAppIcons = {
	svg: string;
	png180: string;
	png192: string;
	png512: string;
};

export type PwaAppConfig = {
	key: PwaAppKey;
	/** Unique install identity for the web app manifest `id` field. */
	id: string;
	route: `/${string}`;
	name: string;
	shortName: string;
	description: string;
	startUrl: `/${string}`;
	scope: `/${string}`;
	display: 'standalone';
	backgroundColor: string;
	themeColor: string;
	icons: PwaAppIcons;
	manifestPath: string;
};

function iconPaths(folder: PwaAppKey): PwaAppIcons {
	const base = `/icons/${folder}`;
	return {
		svg: `${base}/icon.svg`,
		png180: `${base}/icon-180.png`,
		png192: `${base}/icon-192.png`,
		png512: `${base}/icon-512.png`
	};
}

function app(input: {
	key: PwaAppKey;
	route: `/${string}`;
	name: string;
	shortName: string;
	description: string;
}): PwaAppConfig {
	const icons = iconPaths(input.key);
	return {
		key: input.key,
		id: absoluteSiteUrl(input.route),
		route: input.route,
		name: input.name,
		shortName: input.shortName,
		description: input.description,
		startUrl: input.route,
		scope: input.route,
		display: 'standalone',
		backgroundColor: PWA_BACKGROUND_COLOR,
		themeColor: PWA_THEME_COLOR,
		icons,
		manifestPath: `/icons/${input.key}/manifest.webmanifest`
	};
}

export const PWA_APPS = {
	'dice-roller': app({
		key: 'dice-roller',
		route: '/dice-roller',
		name: 'Dice Roller',
		shortName: 'Dice',
		description:
			'Roll RPG dice with the same notation, advantage, and saved history as the terminal.'
	}),
	'lambda-terminal': app({
		key: 'lambda-terminal',
		route: '/terminal',
		name: 'λterminal',
		shortName: 'λterminal',
		description:
			'A command console for this site: résumé, published writing, page navigation, and dice.'
	}),
	'carrier-payroll': app({
		key: 'carrier-payroll',
		route: '/payroll',
		name: 'Carrier Payroll',
		shortName: 'Payroll',
		description: 'Private estimate of carrier earnings. Not a guaranteed annual salary.'
	})
} as const satisfies Record<PwaAppKey, PwaAppConfig>;

export const PWA_APP_LIST: readonly PwaAppConfig[] = Object.values(PWA_APPS);

const PWA_BY_ROUTE = new Map<string, PwaAppConfig>(
	PWA_APP_LIST.map((entry) => [entry.route, entry])
);

export type WebAppManifestDocument = {
	id: string;
	name: string;
	short_name: string;
	description: string;
	start_url: string;
	scope: string;
	display: 'standalone';
	background_color: string;
	theme_color: string;
	icons: Array<{
		src: string;
		sizes: string;
		type: 'image/png';
		purpose: 'any';
	}>;
};

export function webAppManifest(appConfig: PwaAppConfig): WebAppManifestDocument {
	return {
		id: appConfig.id,
		name: appConfig.name,
		short_name: appConfig.shortName,
		description: appConfig.description,
		start_url: appConfig.startUrl,
		scope: appConfig.scope,
		display: appConfig.display,
		background_color: appConfig.backgroundColor,
		theme_color: appConfig.themeColor,
		icons: [
			{
				src: appConfig.icons.png192,
				sizes: '192x192',
				type: 'image/png',
				purpose: 'any'
			},
			{
				src: appConfig.icons.png512,
				sizes: '512x512',
				type: 'image/png',
				purpose: 'any'
			}
		]
	};
}

export function webAppManifestJson(appConfig: PwaAppConfig): string {
	return `${JSON.stringify(webAppManifest(appConfig), null, '\t')}\n`;
}

function normalizePath(pathname: string): string {
	if (pathname.length > 1 && pathname.endsWith('/')) return pathname.slice(0, -1);
	return pathname || '/';
}

/** Route-scoped PWA identity, or null for ordinary website pages. */
export function pwaAppForPath(pathname: string): PwaAppConfig | null {
	return PWA_BY_ROUTE.get(normalizePath(pathname)) ?? null;
}

export type PagePwaMetadata = {
	manifestHref: string;
	appleTouchIconHref: string;
	faviconHref: string;
	applicationName: string;
	themeColor: string;
};

export function pagePwaMetadata(appConfig: PwaAppConfig): PagePwaMetadata {
	return {
		manifestHref: appConfig.manifestPath,
		appleTouchIconHref: appConfig.icons.png180,
		faviconHref: appConfig.icons.svg,
		applicationName: appConfig.name,
		themeColor: appConfig.themeColor
	};
}

/** Guard: every install id stays on the public site origin. */
export function assertPwaIdsOnSiteOrigin(apps: readonly PwaAppConfig[] = PWA_APP_LIST): void {
	for (const entry of apps) {
		if (!entry.id.startsWith(`${SITE_ORIGIN}/`)) {
			throw new Error(`PWA id must be under ${SITE_ORIGIN}: ${entry.id}`);
		}
	}
}
