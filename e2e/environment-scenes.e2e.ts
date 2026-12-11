import { expect, test, type Page } from '@playwright/test';

test('manual scenes render on the homepage and payroll stays dry', async ({ page }) => {
	test.setTimeout(180_000);
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await page.setViewportSize({ width: 1280, height: 800 });

	await show(page, 'snow light', 'snow', 'snow-light');
	await show(page, 'snow', 'snow', 'snow-moderate');
	await show(page, 'snow heavy', 'snow', 'snow-heavy');
	await show(page, 'snow blizzard', 'blizzard', 'snow-blizzard');
	await show(page, 'rain light', 'rain', 'rain-light');
	await show(page, 'rain', 'rain', 'rain-moderate');
	await show(page, 'rain heavy', 'rain', 'rain-heavy');
	await show(page, 'glass on', 'rain', 'glass', async (shot) => {
		await shot.getByRole('textbox', { name: 'Command' }).fill('rain');
		await shot.getByRole('textbox', { name: 'Command' }).press('Enter');
		await shot.getByRole('textbox', { name: 'Command' }).fill('glass on');
		await shot.getByRole('textbox', { name: 'Command' }).press('Enter');
	});
	await show(page, 'heat', 'heat', 'heat');
	await show(page, 'fog', 'fog', 'fog');
	await show(page, 'storm', 'storm', 'storm');

	await page.route('**/api/weather?**', async (route) => {
		const url = new URL(route.request().url());
		url.searchParams.set('fixture', 'mist');
		await route.continue({ url: url.toString() });
	});
	await page.goto('/');
	await expect(page.locator('.snow-canvas')).toHaveAttribute('data-scene', 'mist');
	await page.waitForTimeout(1100);
	await page.screenshot({ path: 'test-results/environment/mist.png', fullPage: false });
	await page.unroute('**/api/weather?**');

	await page.goto('/terminal');
	const input = page.getByRole('textbox', { name: 'Command' });
	await expect(input).toHaveAttribute('data-ready', 'true');
	for (const command of [
		'environment auto',
		'environment status',
		'environment off',
		'rain off',
		'glass off',
		'heat off',
		'fog off',
		'storm off'
	]) {
		await input.fill(command);
		await input.press('Enter');
		await expect(page.getByRole('log')).toContainText(command.split(' ')[0] ?? command);
	}
	await expect(page.locator('.snow-canvas')).toHaveCount(0);

	await page.goto('/payroll');
	await expect(page.getByRole('heading', { name: 'Carrier payroll' })).toBeVisible();
	await expect(page.locator('.snow-canvas')).toHaveCount(0);
	await expect(page.locator('.glass-canvas')).toHaveCount(0);
});

async function show(
	page: Page,
	command: string,
	scene: string,
	name: string,
	prepare?: (page: Page) => Promise<void>
) {
	await page.goto('/terminal');
	const input = page.getByRole('textbox', { name: 'Command' });
	await expect(input).toHaveAttribute('data-ready', 'true');
	if (prepare) await prepare(page);
	else {
		await input.fill(command);
		await input.press('Enter');
	}
	await expect(page.getByRole('log')).toContainText(command);
	await page.locator('a.site-logo').click();
	await expect(page).toHaveURL('/');
	const canvas = page.locator('.snow-canvas');
	await expect(canvas).toHaveAttribute('data-scene', scene);
	if (name === 'glass') await expect(canvas).toHaveAttribute('data-glass', 'on');
	await page.waitForTimeout(name === 'storm' ? 1600 : 1100);
	await page.screenshot({
		path: `test-results/environment/${name}.png`,
		fullPage: false
	});
}
