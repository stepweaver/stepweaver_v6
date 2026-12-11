import { expect, test, type Locator } from '@playwright/test';

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

// Inspect the animation synchronously during native activation rather than racing
// against the short animation duration after Playwright returns.
async function observeSignal(control: Locator) {
	await control.evaluate((element) => {
		element.addEventListener(
			'click',
			() => {
				const burst = element
					.getAnimations()
					.find((animation) => animation.id === 'signal-feedback');
				const frames = (burst?.effect as KeyframeEffect | null)?.getKeyframes() ?? [];
				element.setAttribute('data-test-signal', burst ? 'received' : 'missing');
				element.setAttribute(
					'data-test-chromatic',
					String(frames.some((frame) => 'textShadow' in frame))
				);
			},
			{ once: true }
		);
	});
}

test('a mobile tap acknowledges activation and opens search immediately', async ({ page }) => {
	await page.goto('/');
	await expect(page.locator('[data-ready="true"]')).toHaveCount(1);

	const search = page.getByRole('button', { name: 'Search' });
	const palette = page.getByRole('dialog', { name: 'Command palette' });
	await observeSignal(search);
	await search.tap();
	await expect(search).toHaveAttribute('data-test-signal', 'received');
	await expect(search).toHaveAttribute('data-test-chromatic', 'true');
	await expect(palette).toBeVisible();

	await page.keyboard.press('Escape');
	await expect(palette).toBeHidden();

	// WebKit does not focus a button on tap, so the palette may have no control to restore.
	// Focus it directly and confirm keyboard activation still gets the same acknowledgment.
	await search.focus();
	await observeSignal(search);
	await search.press('Enter');
	await expect(search).toHaveAttribute('data-test-signal', 'received');
	await expect(search).toHaveAttribute('data-test-chromatic', 'true');
	await expect(palette).toBeVisible();
});

test('reduced motion keeps acknowledgment without chromatic distortion', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/');
	await expect(page.locator('[data-ready="true"]')).toHaveCount(1);

	const search = page.getByRole('button', { name: 'Search' });
	await observeSignal(search);
	await search.tap();
	await expect(search).toHaveAttribute('data-test-signal', 'received');
	await expect(search).toHaveAttribute('data-test-chromatic', 'false');
	await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
});
