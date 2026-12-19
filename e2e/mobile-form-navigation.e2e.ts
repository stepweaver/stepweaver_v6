import { expect, test, type Page } from '@playwright/test';

/**
 * Mobile form + navigation regression.
 * Chromium runs via the `site` project. Playwright WebKit runs via `mobile-webkit`.
 * Neither replaces physical iPhone Safari verification.
 */

const PASSPHRASE = 'e2e-payroll-passphrase';
const MOBILE_WIDTHS = [320, 375, 390, 402, 430, 768] as const;
const DESKTOP_WIDTH = 1440;

async function openPayroll(page: Page) {
	await page.goto('/payroll');
	await page.getByLabel('Username').fill('payroll');
	await page.getByLabel('Passphrase').fill(PASSPHRASE);
	await page.getByRole('button', { name: 'Enter' }).click();
	await expect(page.getByRole('heading', { name: 'Add a tour' })).toBeVisible({
		timeout: 20_000
	});
}

async function pageFitsViewport(page: Page) {
	return page.evaluate(
		() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
	);
}

async function inputFitsParent(page: Page, selector: string) {
	return page.evaluate((sel) => {
		const el = document.querySelector(sel);
		if (!(el instanceof HTMLElement) || !el.parentElement) return false;
		const rect = el.getBoundingClientRect();
		const parent = el.parentElement.getBoundingClientRect();
		return rect.left >= parent.left - 0.5 && rect.right <= parent.right + 0.5;
	}, selector);
}

test('date inputs stay inside their fields across mobile widths', async ({ page }) => {
	test.setTimeout(60_000);
	await page.setViewportSize({ width: 390, height: 844 });
	await openPayroll(page);

	for (const width of MOBILE_WIDTHS) {
		await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
		await page.getByRole('link', { name: 'Timecard' }).click();
		const date = page.locator('#entry-date');
		await expect(date).toBeVisible();
		const dateBox = (await date.boundingBox())!;
		expect(dateBox.width).toBeLessThanOrEqual(241);
		expect(dateBox.height).toBeGreaterThanOrEqual(44);
		if (width < 640) {
			const parent = (await date.locator('..').boundingBox())!;
			expect(dateBox.width).toBeLessThan(parent.width);
			const bt = (await page.locator('#entry-bt').boundingBox())!;
			const et = (await page.locator('#entry-et').boundingBox())!;
			expect(Math.abs(bt.y - et.y)).toBeLessThanOrEqual(1);
		}
		expect(await inputFitsParent(page, '#entry-date')).toBe(true);
		expect(await inputFitsParent(page, '#entry-bt')).toBe(true);
		const work = page.getByLabel('Work performed', { exact: true });
		await expect(work).toHaveValue('city');
		await work.selectOption('rural');
		expect(await pageFitsViewport(page)).toBe(true);
		await work.selectOption('mixed');
		await expect(page.locator('#entry-rural-hours')).toBeVisible();
		expect(await inputFitsParent(page, '#entry-rural-hours')).toBe(true);
		expect(await inputFitsParent(page, '#entry-date')).toBe(true);
		expect(await pageFitsViewport(page)).toBe(true);
		await work.selectOption('city');
		expect(
			await page.locator('#entry-date').evaluate((el) => getComputedStyle(el).textAlign)
		).toMatch(/start|left/);
		expect(await pageFitsViewport(page)).toBe(true);

		await page.getByRole('link', { name: 'Earnings' }).click();
		await page.locator('summary', { hasText: 'Pay settings' }).click();
		await expect(page.locator('#rate-effective')).toBeVisible();
		expect(await inputFitsParent(page, '#rate-effective')).toBe(true);
		expect(
			await page.locator('#rate-effective').evaluate((el) => getComputedStyle(el).textAlign)
		).toMatch(/start|left/);
		expect(await pageFitsViewport(page)).toBe(true);
	}
});

test('timecard rows stay joined and use edgeless pay metrics', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await openPayroll(page);
	await expect(page.locator('.day-summary')).toHaveCount(7);

	for (const width of MOBILE_WIDTHS) {
		await page.setViewportSize({ width, height: 844 });
		const rows = await page.locator('.day-summary').evaluateAll((elements) =>
			elements.map((row) => {
				const cells = Array.from(row.children);
				const rects = cells.map((cell) => cell.getBoundingClientRect());
				return {
					display: getComputedStyle(cells[0]).display,
					verticalOffset: Math.max(...rects.map((rect) => Math.abs(rect.bottom - rects[0].bottom))),
					border: getComputedStyle(row).borderBottomWidth
				};
			})
		);
		for (const row of rows) {
			expect(row.display).toBe('table-cell');
			expect(row.verticalOffset).toBeLessThanOrEqual(1);
			expect(row.border).toBe('1px');
		}
		await expect(page.locator('.pay-metric').first()).toHaveCSS('border-left-width', '0px');
		await expect(page.locator('.timecard-week-nav')).toHaveCSS('border-left-width', '0px');
		await expect(page.locator('#entry-date')).toHaveCSS('border-left-width', '0px');
		expect(await pageFitsViewport(page)).toBe(true);
	}

	const day = page.locator('.day-toggle').first();
	await day.focus();
	await page.keyboard.press('Enter');
	await expect(day).toHaveAttribute('aria-expanded', 'true');
	await page.keyboard.press('Enter');
	await expect(day).toHaveAttribute('aria-expanded', 'false');
});

test.describe('mobile navigation chrome', () => {
	test.use({ hasTouch: true });

	test('sticky nav stays reachable while scrolling and responds to pointer/touch', async ({
		page
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/');
		await expect(page.locator('[data-ready="true"]')).toHaveCount(1);

		const menu = page.getByRole('button', { name: 'Open navigation menu' });
		const search = page.getByRole('button', { name: 'Search' });
		const chat = page.getByRole('button', { name: 'Open chat' });

		await expect(menu).toBeVisible();
		await expect(search).toBeVisible();
		await expect(chat).toBeVisible();

		await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
		await page.waitForTimeout(100);

		const afterScroll = await menu.boundingBox();
		expect(afterScroll).not.toBeNull();
		expect(afterScroll!.y).toBeGreaterThanOrEqual(0);
		expect(afterScroll!.y).toBeLessThan(120);

		const headerPos = await page
			.locator('.site-header')
			.evaluate((el) => getComputedStyle(el).position);
		expect(headerPos).toBe('sticky');

		const menuHit = await page.evaluate(() => {
			const button = document.querySelector('.menu-toggle');
			if (!(button instanceof HTMLElement)) return null;
			const box = button.getBoundingClientRect();
			const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
			return hit ? Boolean(button.contains(hit) || hit === button) : false;
		});
		expect(menuHit).toBe(true);

		await menu.tap();
		await expect(page.locator('#mobile-navigation')).toBeVisible();
		await page
			.getByRole('navigation', { name: 'Mobile' })
			.getByRole('link', { name: 'About' })
			.tap();
		await expect(page).toHaveURL(/\/about$/);
		await expect(page.locator('#mobile-navigation')).toHaveCount(0);

		await page.goBack();
		await expect(page).toHaveURL(/\/$/);
		await expect(page.getByRole('button', { name: 'Open navigation menu' })).toBeVisible();

		await search.tap();
		const dialog = page.getByRole('dialog', { name: 'Command palette' });
		await expect(dialog).toBeVisible();

		const backdropBlocksChat = await page.evaluate(() => {
			const chatButton = document.querySelector('button.open');
			if (!(chatButton instanceof HTMLElement)) return true;
			const box = chatButton.getBoundingClientRect();
			const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
			return hit !== chatButton && !chatButton.contains(hit);
		});
		expect(backdropBlocksChat).toBe(true);

		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();

		await chat.tap();
		const chatPanel = page.getByRole('region', { name: 'λlambda chat' });
		await expect(chatPanel).toBeVisible();
		await chatPanel.getByRole('button', { name: 'Minimize', exact: true }).tap();
		await expect(chatPanel).toHaveCount(0);
	});

	test('repeated route transitions keep navigation interactive', async ({ page }) => {
		await page.setViewportSize({ width: 402, height: 874 });
		await page.goto('/');
		await expect(page.locator('[data-ready="true"]')).toHaveCount(1);

		for (const dest of ['About', 'Writing', 'Contact'] as const) {
			await page.getByRole('button', { name: 'Open navigation menu' }).tap();
			await expect(page.locator('#mobile-navigation')).toBeVisible();
			await page
				.getByRole('navigation', { name: 'Mobile' })
				.getByRole('link', { name: dest })
				.tap();
			await expect(page.locator('#mobile-navigation')).toHaveCount(0);
		}

		await page.goBack();
		await page.goBack();
		await expect(page.getByRole('button', { name: 'Open navigation menu' })).toBeVisible();
		await page.getByRole('button', { name: 'Open navigation menu' }).tap();
		await expect(page.locator('#mobile-navigation')).toBeVisible();
		await page.getByRole('button', { name: 'Close navigation menu' }).tap();
		await expect(page.locator('#mobile-navigation')).toHaveCount(0);
	});
});

test('desktop navigation chrome stays on the primary row and palette trigger', async ({ page }) => {
	await page.setViewportSize({ width: DESKTOP_WIDTH, height: 900 });
	await page.goto('/');
	await expect(page.locator('[data-ready="true"]')).toHaveCount(1);

	await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Open navigation menu' })).toBeHidden();
	await expect(page.getByRole('button', { name: 'Ctrl+K' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Search' })).toBeHidden();

	await page.keyboard.press('Control+k');
	await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeHidden();
});
