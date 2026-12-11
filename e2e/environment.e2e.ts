import { expect, test } from '@playwright/test';

test('one effects toggle replaces the snow buttons and follows Granger', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	const weather = page.waitForRequest((request) =>
		request.url().includes('/api/weather?lat=41.753&lon=-86.111')
	);
	await page.setViewportSize({ width: 1440, height: 900 });
	const response = await page.goto('/');
	expect(response?.headers()['permissions-policy'] ?? '').toContain('geolocation=()');
	expect(response?.headers()['permissions-policy'] ?? '').not.toContain('geolocation=(self)');
	await weather;

	await expect(page.getByRole('button', { name: 'Pause snow' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Hide snow' })).toHaveCount(0);
	await expect(page.locator('.site-header')).not.toContainText('°');
	const toggle = page.getByRole('button', { name: 'Environmental effects' });
	await expect(toggle).toBeEnabled();
	await expect(toggle).toHaveAttribute('aria-pressed', 'true');
	await expect(page.locator('.snow-canvas')).toHaveCount(1);
	await expect(page.locator('canvas.circuit-canvas')).toHaveCount(1);

	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
	);
	expect(overflow).toBe(true);

	await toggle.focus();
	await page.keyboard.press('Space');
	await expect(toggle).toHaveAttribute('aria-pressed', 'false');
	await expect(page.locator('.snow-canvas')).toHaveCount(0);
	await expect(page.locator('canvas.circuit-canvas')).toHaveCount(1);

	let requests = 0;
	page.on('request', (request) => {
		if (request.url().includes('/api/weather')) requests += 1;
	});
	await page.reload();
	await expect(page.getByRole('button', { name: 'Environmental effects' })).toBeEnabled();
	await expect(page.getByRole('button', { name: 'Environmental effects' })).toHaveAttribute(
		'aria-pressed',
		'false'
	);
	await expect(page.locator('.snow-canvas')).toHaveCount(0);
	await expect(page.locator('canvas.circuit-canvas')).toHaveCount(1);
	expect(requests).toBe(0);
});

test('the phone header stays clear and the menu holds the effects toggle', async ({ page }) => {
	page.on('pageerror', (error) => console.log('PAGEERROR', error.message));
	page.on('console', (message) => {
		console.log('CONSOLE', message.type(), message.text());
	});
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');

	await expect(
		page.locator('.site-header').getByRole('button', { name: 'Environmental effects' })
	).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Pause snow' })).toHaveCount(0);
	const header = await page.locator('.site-header-inner').boundingBox();
	expect(header?.height ?? 999).toBeLessThan(72);
	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
	);
	expect(overflow).toBe(true);

	const menu = page.getByRole('button', { name: 'Open navigation menu' });
	const hit = await menu.evaluate((element) => {
		const box = element.getBoundingClientRect();
		const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
		element.click();
		return {
			same: top === element || element.contains(top),
			tag: top?.tagName ?? null,
			className: top instanceof Element ? top.className : null,
			expanded: element.getAttribute('aria-expanded'),
			onclickAttr: element.getAttribute('onclick'),
			onclickType: typeof element.onclick,
			search: typeof document.querySelector('.palette-link')?.onclick,
			theme: typeof document.querySelector('.scheme-toggle, .header-tools button')?.onclick,
			effects: typeof document.querySelector('.effects-toggle')?.onclick
		};
	});
	console.log('dom-click', hit);
	console.log('nav-after-dom', await page.locator('#mobile-navigation').count());
	const effects = page
		.getByRole('navigation', { name: 'Mobile' })
		.getByRole('button', { name: 'Environmental effects' });
	await expect(effects).toBeVisible();
	await effects.focus();
	await expect(effects).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(effects).toHaveAttribute('aria-pressed', 'false');
	const openOverflow = await page.evaluate(
		() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
	);
	expect(openOverflow).toBe(true);
});

test('reduced motion keeps environmental effects off without stopping the signature background', async ({
	page
}) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.addInitScript(() => localStorage.setItem('stepweaver-environment', 'on'));
	let requests = 0;
	page.on('request', (request) => {
		if (request.url().includes('/api/weather')) requests += 1;
	});
	await page.goto('/');
	await expect(page.getByRole('button', { name: 'Environmental effects' })).toBeEnabled();
	await expect(page.locator('.snow-canvas')).toHaveCount(0);
	await expect(page.locator('canvas.circuit-canvas')).toHaveCount(1);
	await expect(page.locator('canvas.circuit-canvas')).toHaveAttribute('data-motion', 'reduced');
	expect(requests).toBe(0);
});
