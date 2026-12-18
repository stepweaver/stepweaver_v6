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

test('footer fills the bottom of short pages without creating a scroll gap', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 1200 });
	await page.goto('/privacy');
	const footer = page.getByRole('contentinfo');
	await expect(footer).toBeVisible();

	await expect
		.poll(() =>
			footer.evaluate((element) => Math.abs(element.getBoundingClientRect().bottom - innerHeight))
		)
		.toBeLessThanOrEqual(1);
	expect(
		await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)
	).toBeLessThanOrEqual(1);
});

test('footer stays at the viewport bottom while scrolling and resizing', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/privacy');
	const footer = page.getByRole('contentinfo');
	const chat = page.getByRole('button', { name: 'Open chat' });
	const palette = page.getByRole('button', { name: 'Ctrl+K' });
	await expect(footer).toBeVisible();

	for (const width of [320, 390, 1440]) {
		await page.setViewportSize({ width, height: 760 });
		await page.evaluate(() => {
			document.documentElement.style.scrollBehavior = 'auto';
			document.getElementById('main')!.style.minHeight = '2500px';
			window.scrollTo(0, 0);
		});

		for (const progress of [0, 0.5, 1]) {
			await page.evaluate((position) => {
				window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * position);
			}, progress);
			await expect
				.poll(() =>
					footer.evaluate((element) =>
						Math.abs(element.getBoundingClientRect().bottom - innerHeight)
					)
				)
				.toBeLessThanOrEqual(1);

			await expect(footer).toHaveCSS('opacity', '1');
			const footerBox = (await footer.boundingBox())!;
			const chatBox = (await chat.boundingBox())!;
			expect(chatBox.y + chatBox.height).toBeLessThanOrEqual(footerBox.y);
			if (width >= 1024) {
				const paletteBox = (await palette.boundingBox())!;
				expect(paletteBox.y + paletteBox.height).toBeLessThanOrEqual(footerBox.y);
			}
			await expect(footer.getByRole('link', { name: 'Contact' })).toBeInViewport();
		}

		const mainBox = (await page.locator('#main').boundingBox())!;
		const footerBox = (await footer.boundingBox())!;
		expect(mainBox.y + mainBox.height).toBeLessThanOrEqual(footerBox.y + 1);

		await chat.click();
		const panel = page.getByRole('region', { name: 'λlambda chat' });
		await expect(panel).toBeVisible();
		const panelBox = (await panel.boundingBox())!;
		expect(panelBox.y).toBeGreaterThanOrEqual(0);
		expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(footerBox.y);
		await panel.getByRole('button', { name: 'Minimize', exact: true }).click();
	}

	await page.goto('/terminal');
	await expect(footer).toHaveCount(0);
});

test('idle footer fades out without blocking content, then returns on scroll or focus', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 760 });
	await page.goto('/privacy');
	const footer = page.getByRole('contentinfo');
	const footerLink = footer.getByRole('link', { name: 'Contact' });
	const chat = page.getByRole('button', { name: 'Open chat' });

	await page.evaluate(() => {
		document.documentElement.style.scrollBehavior = 'auto';
		document.getElementById('main')!.style.minHeight = '2500px';
		window.scrollTo(0, 0);
	});

	await expect(footer).toHaveCSS('opacity', '0');
	await expect(footer).toHaveCSS('pointer-events', 'none');
	await expect(chat).toBeInViewport();
	const hiddenFooterBox = (await footer.boundingBox())!;
	const chatBox = (await chat.boundingBox())!;
	expect(chatBox.y + chatBox.height).toBeGreaterThan(hiddenFooterBox.y);
	expect(
		await footer.evaluate((element) => {
			const box = element.getBoundingClientRect();
			const target = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
			return target?.closest('main')?.id;
		})
	).toBe('main');

	await footerLink.focus();
	await expect(footerLink).toBeFocused();
	await expect(footer).toHaveCSS('opacity', '1');
	await expect(footer).toHaveCSS('pointer-events', 'auto');
	await footerLink.blur();
	await expect(footer).toHaveCSS('opacity', '0');

	await page.evaluate(() => window.scrollTo(0, 200));
	await expect(footer).toHaveCSS('opacity', '1');
	await expect(footer).toHaveCSS('opacity', '0');

	await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
	await expect(footer).toHaveCSS('opacity', '1');
	await page.waitForTimeout(2250);
	await expect(footer).toHaveCSS('opacity', '1');

	await page.setViewportSize({ width: 1440, height: 1200 });
	await page.goto('/privacy');
	await page.waitForTimeout(2250);
	await expect(footer).toHaveCSS('opacity', '1');
});
