import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

test('native palette isolates the background, dismisses, and restores keyboard focus', async ({
	page
}) => {
	await page.goto('/about');
	await expect(page.locator('[data-ready="true"]')).toHaveCount(1);
	const trigger = page.getByRole('button', { name: 'Search' });
	await trigger.focus();
	await trigger.press('Enter');

	const modal = page.locator('dialog:modal');
	const search = modal.getByRole('combobox', { name: 'Search' });
	await expect(modal).toBeVisible();
	await expect(search).toBeFocused();
	// Playwright role selectors derive visibility from DOM rather than the
	// browser's modal inertness. Verify the browser's real hit testing instead.
	const blocked = await page.locator('button.open').evaluate((element) => {
		const rect = element.getBoundingClientRect();
		const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
		return hit !== element && !element.contains(hit);
	});
	expect(blocked).toBe(true);
	await page.locator('.site-logo').evaluate((element) => (element as HTMLElement).focus());
	await expect(search).toBeFocused();

	// Both standard IME composition and the legacy Safari confirmation code
	// must leave the selected command untouched.
	await search.fill('resume');
	await search.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
	await search.dispatchEvent('keydown', { key: 'Enter', keyCode: 229 });
	await expect(page).toHaveURL(/\/about$/);
	await expect(modal).toBeVisible();

	await page.keyboard.press('Escape');
	await expect(page.locator('dialog.palette')).toHaveCount(0);
	await expect(trigger).toBeFocused();

	await trigger.press('Enter');
	await expect(modal).toBeVisible();
	await page.mouse.click(1, 1);
	await expect(page.locator('dialog.palette')).toHaveCount(0);

	await trigger.press('Enter');
	await expect(modal).toBeVisible();
	await modal.getByRole('button', { name: 'Close command palette' }).click();
	await expect(page.locator('dialog.palette')).toHaveCount(0);
});

test('native journal progress exposes named, correct ranges', async ({ page }) => {
	await page.goto('/field-journal');
	const goal = page.getByRole('progressbar', { name: '2,500-mile goal' });
	await expect(goal).toHaveJSProperty('tagName', 'PROGRESS');
	await expect(goal).toHaveJSProperty('max', 2500);
	await expect(goal).toHaveJSProperty('value', 16);
	const next = page.getByRole('progressbar', { name: 'Next distance' });
	await expect(next).toHaveJSProperty('tagName', 'PROGRESS');
	await expect(next).toHaveJSProperty('max', 15);
	await expect(next).toHaveJSProperty('value', 6);
	await expect(next).toHaveAttribute('aria-valuetext', '9 miles to 25');
});

test('reduced motion disables document smooth scrolling, and the skip link focuses main', async ({
	page
}) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/');
	await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'auto');
	const skip = page.getByRole('link', { name: 'Skip to main content' });
	await skip.focus();
	await skip.press('Enter');
	await expect(page.getByRole('main')).toBeFocused();
	await expect(page.getByRole('img', { name: 'Stephen Weaver' })).toHaveAttribute(
		'fetchpriority',
		'high'
	);
	await expect(page.locator('.writing-home .lead img')).toHaveAttribute('loading', 'lazy');
});
