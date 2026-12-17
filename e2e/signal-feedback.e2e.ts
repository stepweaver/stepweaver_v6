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
					'data-test-duration',
					String(burst?.effect?.getTiming().duration)
				);
				const scan = element.querySelector('[data-signal-scan]');
				element.setAttribute(
					'data-test-scan',
					String(scan?.getAnimations().some((animation) => animation.id === 'signal-scan'))
				);
				element.setAttribute(
					'data-test-stationary',
					String(frames.every((frame) => !('transform' in frame) && !('translate' in frame)))
				);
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
	await expect(search).toHaveAttribute('data-test-duration', '480');
	await expect(search).toHaveAttribute('data-test-scan', 'true');
	await expect(search).toHaveAttribute('data-test-stationary', 'true');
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
	await expect(search).toHaveAttribute('data-test-duration', '160');
	await expect(search).toHaveAttribute('data-test-scan', 'false');
	await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
});

test.describe('desktop signal acquisition', () => {
	test.use({ hasTouch: false, viewport: { width: 1280, height: 900 } });

	test('hover tears and scans once, then settles without moving the target', async ({ page }) => {
		await page.goto('/');
		await expect(page.locator('[data-ready="true"]')).toHaveCount(1);
		const action = page.getByRole('link', { name: 'Open Terminal' });
		const initial = await action.boundingBox();

		await action.evaluate((element) => {
			element.addEventListener(
				'pointerover',
				() => {
					const burst = element
						.getAnimations()
						.find((animation) => animation.id === 'signal-acquire');
					const scan = element.querySelector('[data-signal-scan]');
					element.setAttribute('data-test-acquire', burst ? 'received' : 'missing');
					element.setAttribute(
						'data-test-scan',
						String(scan?.getAnimations().some((animation) => animation.id === 'signal-scan'))
					);
				},
				{ once: true }
			);
		});
		await action.hover();
		await expect(action).toHaveAttribute('data-test-acquire', 'received');
		await expect(action).toHaveAttribute('data-test-scan', 'true');
		expect(await action.boundingBox()).toEqual(initial);
		await expect
			.poll(() =>
				action.evaluate((element) =>
					element.getAnimations().some((animation) => animation.id === 'signal-acquire')
				)
			)
			.toBe(false);
		expect(await action.evaluate((element) => getComputedStyle(element).boxShadow)).not.toBe(
			'none'
		);
		expect(await action.boundingBox()).toEqual(initial);
	});

	test('opted-out controls never acquire or acknowledge', async ({ page }) => {
		await page.goto('/');
		await expect(page.locator('[data-ready="true"]')).toHaveCount(1);
		const chat = page.getByRole('button', { name: 'Open chat' });
		await chat.evaluate((element) => element.setAttribute('data-signal-feedback', 'off'));
		await observeSignal(chat);
		await chat.hover();
		expect(
			await chat.evaluate((element) =>
				element.getAnimations().some((animation) => animation.id === 'signal-acquire')
			)
		).toBe(false);
		await chat.click();
		await expect(chat).toHaveAttribute('data-test-signal', 'missing');
		await expect(page.getByRole('region', { name: 'λlambda chat' })).toBeVisible();
	});
});
