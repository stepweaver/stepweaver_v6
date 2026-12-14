import { expect, test } from '@playwright/test';

const widths = [320, 375, 390, 430, 768, 1440] as const;

const routes = [
	{ path: '/', outer: '.hero', inner: '.operator-card' },
	{ path: '/about', outer: '.about', inner: '.panel' },
	{ path: '/services', outer: '.services', inner: '.offer' },
	{ path: '/resume', outer: '.resume-inner', inner: '.sheet' },
	{ path: '/writing', outer: '.writing', inner: '.posts > li' },
	{ path: '/contact', outer: '.contact', inner: 'form' },
	{ path: '/privacy', outer: '.privacy', inner: '.policy' },
	{ path: '/dice-roller', outer: '.roller', inner: '.panel' }
] as const;

for (const route of routes) {
	test(`open content uses the page gutter on ${route.path}`, async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto(route.path);
		const outer = page.locator(route.outer).first();
		const inner = page.locator(route.inner).first();
		await expect(outer).toBeVisible();
		await expect(inner).toBeVisible();

		for (const width of widths) {
			await page.setViewportSize({ width, height: 900 });
			const metrics = await inner.evaluate((element) => {
				const style = getComputedStyle(element);
				return {
					padding: parseFloat(style.paddingLeft) + parseFloat(style.paddingRight),
					border: parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth),
					overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
				};
			});
			expect(metrics.padding, `nested padding at ${width}px`).toBe(0);
			expect(metrics.border, `enclosing border at ${width}px`).toBe(0);
			expect(metrics.overflow, `document overflow at ${width}px`).toBeLessThanOrEqual(1);

			if (width < 640) {
				const outerBox = await outer.boundingBox();
				const innerBox = await inner.boundingBox();
				expect(outerBox).not.toBeNull();
				expect(innerBox).not.toBeNull();
				expect(Math.abs(innerBox!.x - outerBox!.x - 16)).toBeLessThanOrEqual(1);
				expect(innerBox!.width).toBeGreaterThanOrEqual(width - 33);
			}
		}
	});
}

test('contact controls retain their boundary and keyboard focus', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/contact');
	const input = page.locator('.field input').first();
	await expect(input).toBeVisible();
	await expect(input).toHaveCSS('border-bottom-style', 'solid');
	const box = await input.boundingBox();
	expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

	await input.focus();
	await page.keyboard.press('Tab');
	await expect(page.locator('.field input').nth(1)).toBeFocused();
	await expect(page.locator('.field input').nth(1)).toHaveCSS('outline-style', 'solid');
});
