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
				element.setAttribute('data-test-duration', String(burst?.effect?.getTiming().duration));
				const scan = element.querySelector('[data-signal-scan]');
				element.setAttribute(
					'data-test-scan',
					String(scan?.getAnimations().some((animation) => animation.id === 'signal-scan'))
				);
				const rich = Array.from(
					element.querySelectorAll(
						'[data-signal-copy], [data-signal-original], [data-signal-circuit], [data-signal-phosphor]'
					)
				)
					.flatMap((layer) => layer.getAnimations().map((animation) => animation.id))
					.sort();
				element.setAttribute('data-test-rich', rich.join(' '));
				const phosphor = element.querySelector('[data-signal-phosphor]')?.getAnimations()[0];
				element.setAttribute('data-test-tail', String(phosphor?.effect?.getTiming().duration));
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

	const search = page.locator('.palette-link');
	await expect(search).toHaveAccessibleName('Search');
	const palette = page.getByRole('dialog', { name: 'Command palette' });
	await observeSignal(search);
	await search.tap();
	await expect(search).toHaveAttribute('data-test-signal', 'received');
	await expect(search).toHaveAttribute('data-test-chromatic', 'true');
	await expect(search).toHaveAttribute('data-test-duration', '480');
	await expect(search).toHaveAttribute('data-test-scan', 'true');
	await expect(search).toHaveAttribute(
		'data-test-rich',
		'signal-circuit signal-ghost signal-label-recovery signal-phosphor signal-scramble-heavy signal-scramble-light'
	);
	await expect(search).toHaveAttribute('data-test-tail', '820');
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

	const search = page.locator('.palette-link');
	await expect(search).toHaveAccessibleName('Search');
	await observeSignal(search);
	await search.tap();
	await expect(search).toHaveAttribute('data-test-signal', 'received');
	await expect(search).toHaveAttribute('data-test-chromatic', 'false');
	await expect(search).toHaveAttribute('data-test-duration', '160');
	await expect(search).toHaveAttribute('data-test-scan', 'false');
	await expect(search).toHaveAttribute('data-test-rich', '');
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
					const circuit = element.querySelector('[data-signal-circuit]');
					const ghost = element.querySelector('[data-signal-ghost]');
					element.setAttribute(
						'data-test-acquire-rich',
						String(
							circuit?.getAnimations().some((animation) => animation.id === 'signal-circuit') &&
								ghost?.getAnimations().some((animation) => animation.id === 'signal-ghost')
						)
					);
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
		await expect(action).toHaveAttribute('data-test-acquire-rich', 'true');
		await expect(action).toHaveAccessibleName(/^open terminal$/i);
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

	test('navigation hover keeps the glitch on the text, without drawing a box', async ({ page }) => {
		await page.goto('/');
		await expect(page.locator('[data-ready="true"]')).toHaveCount(1);
		const link = page.locator('.desktop-nav .nav-link').first();
		await link.evaluate((element) => {
			element.addEventListener(
				'pointerover',
				() => {
					const burst = element
						.getAnimations()
						.find((animation) => animation.id === 'signal-acquire');
					const frames = (burst?.effect as KeyframeEffect | null)?.getKeyframes() ?? [];
					const ghost = element.querySelector('[data-signal-ghost]');
					element.setAttribute(
						'data-test-text-only',
						String(
							frames.some((frame) => 'textShadow' in frame) &&
								frames.every((frame) => !('boxShadow' in frame)) &&
								ghost?.getAnimations().some((animation) => animation.id === 'signal-ghost')
						)
					);
				},
				{ once: true }
			);
		});
		await link.hover();
		await expect(link).toHaveAttribute('data-test-text-only', 'true');
		await expect(link).toHaveCSS('box-shadow', 'none');
	});

	test('activation corrupts decorative copies then resolves', async ({ page }) => {
		await page.goto('/');
		await expect(page.locator('[data-ready="true"]')).toHaveCount(1);
		const launcher = page.getByRole('button', { name: 'Open chat' });
		const chat = page.locator('button.open[data-ready="true"]');
		const before = await chat.boundingBox();
		await observeSignal(chat);
		await launcher.click();
		await expect(chat).toHaveAttribute('data-test-tail', '820');
		await expect(chat).toHaveAccessibleName('Minimize chat');
		await expect(chat.locator('[data-signal-original]')).toHaveText('Chat');
		await expect(chat.locator('[data-signal-scramble="heavy"]')).toHaveAttribute(
			'aria-hidden',
			'true'
		);
		const copy = await chat
			.locator('[data-signal-scramble="heavy"]')
			.getAttribute('data-signal-copy');
		expect(copy).not.toBe('Chat');
		expect((await chat.textContent())?.trim()).toBe('Chat');
		expect(await chat.boundingBox()).toEqual(before);
		await expect
			.poll(() =>
				chat.evaluate((element) =>
					element
						.getAnimations({ subtree: true })
						.some((animation) => animation.id.startsWith('signal-'))
				)
			)
			.toBe(false);
		await expect(chat.locator('[data-signal-original]')).toHaveCSS('opacity', '1');
		await expect(chat.locator('[data-signal-phosphor]')).toHaveCSS('opacity', '0');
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
		const launcher = page.getByRole('button', { name: 'Minimize chat' });
		await expect(launcher).toHaveAttribute('data-test-signal', 'missing');
		await expect(launcher).toHaveAttribute('data-test-rich', '');
		await expect(page.getByRole('region', { name: 'λlambda chat' })).toBeVisible();
	});
});
