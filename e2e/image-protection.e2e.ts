import { expect, test, type Locator } from '@playwright/test';

async function isBlocked(element: Locator, type: string) {
	return element.evaluate((node, eventType) => {
		const event = new Event(eventType, { bubbles: true, cancelable: true });
		node.dispatchEvent(event);
		return event.defaultPrevented;
	}, type);
}

test('image protection survives navigation and leaves text and links usable', async ({ page }) => {
	await page.goto('/');
	const portrait = page.getByRole('img', { name: 'Stephen Weaver' });
	await expect(portrait).toBeVisible();
	await expect.poll(() => isBlocked(portrait, 'contextmenu')).toBe(true);
	expect(await isBlocked(portrait, 'dragstart')).toBe(true);
	await expect(portrait).toHaveCSS('user-select', 'none');

	const heading = page.getByRole('heading', { name: 'Stephen Weaver', exact: true });
	expect(await isBlocked(heading, 'contextmenu')).toBe(false);
	expect(await isBlocked(heading, 'copy')).toBe(false);

	const leadImage = page.locator('.writing-home .lead img');
	expect(await isBlocked(leadImage, 'contextmenu')).toBe(true);
	await leadImage.click();
	await expect(page).toHaveURL(/\/writing\/integration-boundaries$/);
	const cover = page.getByRole('img', { name: 'Editorial image for Integration boundaries' });
	await expect(cover).toBeVisible();
	expect(await isBlocked(cover, 'contextmenu')).toBe(true);
	expect(await isBlocked(cover, 'dragstart')).toBe(true);
});
