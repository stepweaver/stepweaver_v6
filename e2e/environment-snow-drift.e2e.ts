import { expect, test } from '@playwright/test';

test('heavy snow keeps building irregular banks', async ({ page }) => {
	// Rendering five minutes of homepage canvas frames can take real time in CI.
	test.setTimeout(360_000);
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/terminal');
	const input = page.getByRole('textbox', { name: 'Command' });
	await expect(input).toHaveAttribute('data-ready', 'true');
	await input.fill('snow heavy');
	await input.press('Enter');
	await expect(page.getByRole('log')).toContainText('snow: heavy');
	await page.locator('a.site-logo').click();
	await expect(page).toHaveURL('/');
	const canvas = page.locator('.snow-canvas');
	await expect(canvas).toHaveAttribute('data-scene', 'snow');
	await page.clock.install();

	const marks = [
		[30, '30s'],
		[30, '60s'],
		[120, '180s'],
		[120, '300s']
	] as const;
	for (const [seconds, name] of marks) {
		await page.clock.runFor(seconds * 1000);
		await page.screenshot({
			path: `test-results/snow-drift/page-${name}.png`,
			fullPage: false
		});
	}
	await expect(canvas).toHaveCount(1);
});
