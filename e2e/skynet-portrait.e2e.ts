import { expect, test } from '@playwright/test';

test('Skynet replaces only the operator portrait and restores the headshot', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	const skynetRequests: string[] = [];
	page.on('request', (request) => {
		if (request.url().endsWith('/images/skynet-portrait.webp')) skynetRequests.push(request.url());
	});
	await page.goto('/');

	const profile = page.getByRole('region', { name: 'Operator profile' });
	const portrait = profile.locator('.portrait img');
	const appearance = page.locator('.theme-header').getByLabel('Appearance');
	await expect(appearance).toBeEnabled();
	await expect(portrait).toHaveAttribute('alt', 'Stephen Weaver');
	await expect(portrait).toHaveJSProperty('naturalWidth', 1024);
	expect(skynetRequests).toHaveLength(0);

	await appearance.selectOption('skynet');
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'skynet');
	await expect(portrait).toHaveAttribute('alt', 'λstepweaver Skynet endoskeleton');
	await expect(portrait).toHaveAttribute('src', '/images/skynet-portrait.webp');
	await expect(portrait).toHaveJSProperty('naturalWidth', 640);
	await expect(portrait).toHaveJSProperty('naturalHeight', 640);
	await expect(portrait).toHaveCSS('transform', 'none');
	expect(skynetRequests.length).toBeGreaterThan(0);

	await page.reload();
	await expect(portrait).toHaveAttribute('src', '/images/skynet-portrait.webp');
	await expect(portrait).toHaveJSProperty('naturalWidth', 640);

	await expect(appearance).toBeEnabled();
	await appearance.selectOption('nord');
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'nord');
	await expect(portrait).toHaveAttribute('src', '/images/stephen-weaver-portrait.webp');
	await expect(portrait).toHaveAttribute('alt', 'Stephen Weaver');
	await expect(portrait).toHaveJSProperty('naturalWidth', 1024);
});
