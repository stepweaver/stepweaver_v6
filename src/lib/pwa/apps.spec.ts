import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
	PWA_APP_LIST,
	PWA_APPS,
	assertPwaIdsOnSiteOrigin,
	pwaAppForPath,
	pagePwaMetadata,
	webAppManifest,
	webAppManifestJson
} from './apps';

const staticRoot = join(dirname(fileURLToPath(import.meta.url)), '../../../static');

function staticFile(path: string): string {
	return join(staticRoot, path.replace(/^\//, ''));
}

describe('PWA application registry', () => {
	it('registers the three installable applications with unique ids and launch URLs', () => {
		assertPwaIdsOnSiteOrigin();

		expect(PWA_APP_LIST).toHaveLength(3);
		const ids = PWA_APP_LIST.map((app) => app.id);
		expect(new Set(ids).size).toBe(ids.length);

		expect(PWA_APPS['dice-roller']).toMatchObject({
			name: 'Dice Roller',
			shortName: 'Dice',
			route: '/dice-roller',
			startUrl: '/dice-roller',
			scope: '/dice-roller',
			id: 'https://www.stepweaver.dev/dice-roller',
			display: 'standalone'
		});
		expect(PWA_APPS['lambda-terminal']).toMatchObject({
			name: 'λterminal',
			shortName: 'λterminal',
			route: '/terminal',
			startUrl: '/terminal',
			scope: '/terminal',
			id: 'https://www.stepweaver.dev/terminal'
		});
		expect(PWA_APPS['carrier-payroll']).toMatchObject({
			name: 'Carrier Payroll',
			shortName: 'Payroll',
			route: '/payroll',
			startUrl: '/payroll',
			scope: '/payroll',
			id: 'https://www.stepweaver.dev/payroll'
		});
	});

	it('resolves apps by route and ignores ordinary website pages', () => {
		expect(pwaAppForPath('/dice-roller/')?.key).toBe('dice-roller');
		expect(pwaAppForPath('/terminal')?.name).toBe('λterminal');
		expect(pwaAppForPath('/payroll')?.name).toBe('Carrier Payroll');
		expect(pwaAppForPath('/')).toBeNull();
		expect(pwaAppForPath('/about')).toBeNull();
		expect(pwaAppForPath('/work')).toBeNull();
	});

	it('exposes head-tag metadata for each application', () => {
		const terminal = pagePwaMetadata(PWA_APPS['lambda-terminal']);
		expect(terminal).toEqual({
			manifestHref: '/icons/lambda-terminal/manifest.webmanifest',
			appleTouchIconHref: '/icons/lambda-terminal/icon-180.png',
			faviconHref: '/icons/lambda-terminal/icon.svg',
			applicationName: 'λterminal',
			themeColor: '#14191f'
		});
	});
});

describe('PWA static assets and manifests', () => {
	it('keeps each webmanifest synchronized with the typed registry', () => {
		for (const app of PWA_APP_LIST) {
			const path = staticFile(app.manifestPath);
			expect(existsSync(path), path).toBe(true);
			const onDisk = readFileSync(path, 'utf8');
			expect(onDisk).toBe(webAppManifestJson(app));

			const parsed = JSON.parse(onDisk) as ReturnType<typeof webAppManifest>;
			expect(parsed.id).toBe(app.id);
			expect(parsed.start_url).toBe(app.startUrl);
			expect(parsed.scope).toBe(app.scope);
			expect(parsed.display).toBe('standalone');
			expect(parsed.icons.map((icon) => icon.sizes).sort()).toEqual(['192x192', '512x512']);
		}
	});

	it('ships SVG plus 180, 192, and 512 PNG icons for every application', () => {
		for (const app of PWA_APP_LIST) {
			for (const href of [app.icons.svg, app.icons.png180, app.icons.png192, app.icons.png512]) {
				const path = staticFile(href);
				expect(existsSync(path), path).toBe(true);
				expect(readFileSync(path).byteLength).toBeGreaterThan(0);
			}
		}
	});
});
