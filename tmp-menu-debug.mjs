import { chromium } from '@playwright/test';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.on('pageerror', (error) => console.log('PAGEERROR', error.message));
page.on('console', (message) => {
	const text = message.text();
	if (message.type() === 'error' || text.includes('menu-')) {
		console.log('CONSOLE', message.type(), text);
	}
});
await page.emulateMedia({ reducedMotion: 'no-preference' });
await page.goto('http://localhost:4173/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(800);
const button = page.getByRole('button', { name: 'Open navigation menu' });
console.log('before', await button.getAttribute('aria-expanded'), await button.boundingBox());
const hit = await button.evaluate((element) => {
	const box = element.getBoundingClientRect();
	const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
	return {
		tag: top?.tagName ?? null,
		label: top?.getAttribute?.('aria-label') ?? null,
		className: top?.className ?? null,
		same: top === element || element.contains(top)
	};
});
console.log('hit', hit);
await button.click({ timeout: 5000 });
await page.waitForTimeout(300);
const toggle = page.locator('.menu-toggle');
console.log(
	'after',
	await toggle.getAttribute('aria-expanded'),
	await toggle.getAttribute('aria-label')
);
console.log('mobile', await page.locator('#mobile-navigation').count());
await browser.close();
