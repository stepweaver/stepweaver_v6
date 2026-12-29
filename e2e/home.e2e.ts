import { expect, test } from '@playwright/test';

test('mobile home leads with one profile and keeps one header row', async ({ page }) => {
	for (const width of [320, 390, 464, 768]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/');

		const profile = page.getByRole('region', { name: 'Operator profile' });
		const card = await profile.boundingBox();
		const headline = await profile.getByRole('heading', { level: 1 }).boundingBox();
		const role = await profile.locator('.role').boundingBox();
		const portraitFrame = await profile.locator('.hero-copy .portrait').boundingBox();
		const intro = await profile.locator('.intro').boundingBox();
		const cta = await profile.getByRole('link', { name: 'Open Terminal' }).boundingBox();
		const details = await profile.locator('.profile-details').boundingBox();
		const header = await page.locator('.site-header-inner').boundingBox();

		expect(headline?.y).toBeLessThan(role?.y ?? 0);
		expect(role?.y).toBeLessThan(cta?.y ?? 0);
		expect(cta?.y).toBeLessThan(details?.y ?? 0);
		expect(header?.height ?? 999).toBeLessThan(72);
		await expect(page.locator('.theme-header').getByLabel('Appearance')).toBeHidden();

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
		);
		expect(overflow).toBe(true);
		await expect(page.getByRole('button', { name: 'Search' })).toBeVisible();
		const trigger = await page.getByRole('button', { name: 'Search' }).boundingBox();
		const separated =
			!trigger ||
			!card ||
			trigger.x + trigger.width <= card.x ||
			card.x + card.width <= trigger.x ||
			trigger.y + trigger.height <= card.y ||
			card.y + card.height <= trigger.y;
		expect(separated).toBe(true);

		const matrix = await profile.locator('.matrix-link').boundingBox();
		expect(portraitFrame).not.toBeNull();
		expect(headline && card ? headline.width : 0).toBeGreaterThan((card?.width ?? 0) * 0.9);
		expect(role && card ? role.width : 0).toBeGreaterThan((card?.width ?? 0) * 0.9);
		expect(portraitFrame?.width ?? 0).toBeGreaterThanOrEqual(128);
		expect((portraitFrame?.y ?? 0) + (portraitFrame?.height ?? 0)).toBeLessThanOrEqual(
			intro?.y ?? 0
		);
		expect(portraitFrame?.y ?? 0).toBeGreaterThanOrEqual((role?.y ?? 0) + (role?.height ?? 0));
		expect(matrix && card ? matrix.width : 0).toBeGreaterThan((card?.width ?? 0) * 0.9);
		await expect(profile.getByRole('img', { name: 'Stephen Weaver' })).toBeVisible();
		await expect(profile.getByRole('heading', { name: 'Stephen Weaver' })).toBeVisible();
		await expect(profile.getByText('HMFIC-01')).toBeVisible();
	}

	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	const toggle = page.getByRole('button', { name: 'Switch to light theme' });
	await expect(toggle).toBeEnabled();
	await toggle.focus();
	await page.keyboard.press('Enter');
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

	await page.getByRole('button', { name: 'Open navigation menu' }).click();
	const appearance = page.getByRole('navigation', { name: 'Mobile' }).getByLabel('Appearance');
	await expect(appearance).toBeEnabled();
	await appearance.focus();
	await expect(appearance).toBeFocused();
	await appearance.selectOption('skynet');
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'skynet');
	await expect(page.getByRole('img', { name: 'λstepweaver Skynet endoskeleton' })).toBeVisible();
	await page.reload();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'skynet');
	await expect(page.locator('.site-header .scheme-toggle')).toBeEnabled();
	const profile = page.getByRole('region', { name: 'Operator profile' });
	await expect(profile.getByRole('img', { name: 'λstepweaver Skynet endoskeleton' })).toBeVisible();
	await expect(profile.getByRole('heading', { name: 'Stephen Weaver' })).toBeVisible();
	await expect(profile.locator('[data-matrix-cell]')).toHaveCount(6);

	await page.getByRole('button', { name: 'Search' }).click();
	await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeHidden();
	await page.keyboard.press('Control+k');
	await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
});

test('desktop home places profile details beside the introduction', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/');

	const profile = page.getByRole('region', { name: 'Operator profile' });
	const intro = await profile.locator('.intro').boundingBox();
	const details = await profile.locator('.profile-details').boundingBox();
	const portrait = profile.locator('.hero-copy').getByRole('img', { name: 'Stephen Weaver' });
	const portraitFrame = await profile.locator('.hero-copy .portrait').boundingBox();
	const role = await profile.locator('.role').boundingBox();
	await expect(portrait).toHaveAttribute('src', '/images/stephen-weaver-portrait.webp');
	await expect(portrait).toBeVisible();
	await expect(portrait).toHaveJSProperty('naturalWidth', 1024);
	expect(portraitFrame).not.toBeNull();
	expect(portraitFrame?.x ?? 0).toBeGreaterThanOrEqual((role?.x ?? 0) + (role?.width ?? 0));
	expect((portraitFrame?.y ?? 0) + (portraitFrame?.height ?? 0)).toBeLessThanOrEqual(intro?.y ?? 0);
	expect(intro && intro.x + intro.width).toBeLessThan(details?.x ?? 0);
	expect(intro?.y).toEqual(details?.y);
	await expect(page.locator('.theme-header').getByLabel('Appearance')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Switch to light theme' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Open navigation menu' })).toBeHidden();
	await expect(page.getByRole('button', { name: 'Ctrl+K' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Search' })).toBeHidden();

	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
	);
	expect(overflow).toBe(true);
});

test('home writing shows one lead story and three recent notes', async ({ page }) => {
	async function layout() {
		return page.evaluate(() => {
			const section = document.querySelector('.writing-home');
			const lead = section?.querySelector('.lead');
			const cards = [...(section?.querySelectorAll('.recent a') ?? [])].map((node) =>
				node.getBoundingClientRect()
			);
			const leadBox = lead?.getBoundingClientRect();
			const photo = section?.querySelector('.lead .photo')?.getBoundingClientRect();
			const leadTitle = section?.querySelector('.lead .lead-title');
			const recentTitle = section?.querySelector('.recent h3');
			return {
				lead: leadBox
					? { x: leadBox.x, y: leadBox.y, width: leadBox.width, height: leadBox.height }
					: null,
				photo: photo ? { width: photo.width, height: photo.height } : null,
				cards: cards.map((box) => ({ x: box.x, y: box.y, width: box.width })),
				leadFont: leadTitle ? parseFloat(getComputedStyle(leadTitle).fontSize) : 0,
				recentFont: recentTitle ? parseFloat(getComputedStyle(recentTitle).fontSize) : 0,
				overflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
			};
		});
	}

	for (const width of [390, 464]) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/');
		const writing = page.getByRole('region', { name: 'Writing' });
		await expect(writing.getByRole('link', { name: 'View all writing' })).toHaveAttribute(
			'href',
			'/writing'
		);
		const measured = await layout();
		expect(measured.overflow).toBe(true);
		expect(measured.lead?.y ?? 0).toBeLessThan(measured.cards[0]?.y ?? 0);
		expect(measured.cards).toHaveLength(3);
		for (let index = 1; index < measured.cards.length; index += 1) {
			expect(measured.cards[index].y).toBeGreaterThan(measured.cards[index - 1].y + 8);
			expect(Math.abs(measured.cards[index].x - measured.cards[0].x)).toBeLessThan(2);
		}
		expect(measured.photo?.height ?? 0).toBeGreaterThan(80);
		expect(measured.leadFont).toBeGreaterThan(measured.recentFont);
	}

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/');
	const writing = page.getByRole('region', { name: 'Writing' });
	const lead = writing.locator('.lead');
	await expect(writing.getByRole('heading', { level: 2, name: 'Writing' })).toBeVisible();
	await expect(lead).toHaveAttribute('href', '/writing/integration-boundaries');
	await expect(lead.getByRole('heading', { level: 3 })).toHaveText('Integration boundaries');
	await expect(lead).toContainText('A boundary is the part of the system you can name.');
	await expect(lead).not.toContainText('The line between the tools');
	await expect(lead.locator('img')).toHaveAttribute('src', '/images/lambda_stepweaver.png');
	await expect(writing.getByRole('link', { name: /Workflow handoffs/ })).toHaveAttribute(
		'href',
		'/writing/workflow-handoffs'
	);
	await expect(writing.getByRole('link', { name: /Integration boundaries/ })).toHaveCount(1);
	await expect(writing.getByText('Unpublished operations note')).toHaveCount(0);
	const hero = page.getByRole('region', { name: 'Operator profile' });
	await expect(hero.getByRole('link', { name: 'Open Terminal' })).toBeVisible();
	await expect(hero.getByRole('link', { name: 'Résumé' })).toBeVisible();
	await expect(page.getByText('MATRIX LINK')).toBeVisible();
	await expect(page.getByRole('region', { name: 'Operator profile' })).toBeVisible();

	const desktop = await layout();
	expect(desktop.overflow).toBe(true);
	expect(desktop.cards).toHaveLength(3);
	expect(desktop.lead?.y ?? 0).toBeLessThan(desktop.cards[0]?.y ?? 0);
	expect(Math.abs(desktop.cards[0].y - desktop.cards[1].y)).toBeLessThan(4);
	expect(Math.abs(desktop.cards[1].y - desktop.cards[2].y)).toBeLessThan(4);
	expect(desktop.cards[1].x).toBeGreaterThan(desktop.cards[0].x + 40);
	expect(desktop.cards[2].x).toBeGreaterThan(desktop.cards[1].x + 40);
	expect(desktop.photo?.width ?? 0).toBeGreaterThan(desktop.cards[0].width);
	expect(desktop.leadFont).toBeGreaterThan(desktop.recentFont);
});

test('home states the consulting identity and hides the project catalog', async ({ page }) => {
	await page.goto('/');

	const hero = page.getByRole('region', { name: 'Operator profile' });
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Stephen Weaver');
	await expect(hero.locator('.role')).toHaveText(
		'Business Systems Developer & Systems Integration Consultant'
	);
	await expect(hero.locator('.intro > p')).toHaveText([
		'I design and build the systems businesses run on.',
		'My strength is understanding complex operations, recognizing opportunities for improvement, and developing the software, integrations, and automation to realize them.',
		"I'm driven by an insatiable curiosity about how things work and a persistent conviction that they can work better."
	]);
	await expect(hero.getByRole('link', { name: 'Open Terminal' })).toHaveAttribute(
		'href',
		'/terminal'
	);
	await expect(hero.getByRole('link', { name: 'Résumé' })).toHaveAttribute('href', '/resume');
	await expect(hero.getByRole('link', { name: 'Writing' })).toHaveAttribute('href', '/writing');
	await expect(hero.getByRole('link', { name: 'About' })).toHaveAttribute('href', '/about');
	await expect(hero.getByRole('link', { name: 'Contact' })).toHaveAttribute('href', '/contact');
	await expect(
		hero.locator('a[href="/services"], a[href="/work"], a[href="/lab"], a[href="/play"]')
	).toHaveCount(0);
	await expect(page.getByText('Unpublished operations note')).toHaveCount(0);
	await expect(page.getByText('HMFIC-01')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Occupational Endurance Athlete' })).toHaveAttribute(
		'href',
		'/field-journal'
	);
	await expect(page.getByRole('link', { name: 'GitHub' })).toHaveAttribute(
		'href',
		'https://github.com/stepweaver'
	);
	await expect(page.locator('a[href="/work/stepweaver-dev"]')).toHaveCount(0);
	await expect(page.locator('a[href="/work/silent-auction"]')).toHaveCount(0);
	await expect(page.locator('body')).not.toContainText('Silent Auction');
});

test('only Veteran links to the unlisted Yankee Samurai reflection', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	const tags = page.getByRole('region', { name: 'Operator profile' }).locator('.tags');
	await expect(tags.getByRole('listitem')).toHaveText(['Veteran', 'Business Analyst', 'Developer']);
	await expect(tags.getByRole('link')).toHaveCount(1);
	const veteran = tags.getByRole('link', { name: 'Veteran', exact: true });
	await expect(veteran).toHaveAttribute('href', '/yankee-samurai');
	await expect(page.locator('a[href="/yankee-samurai"]')).toHaveCount(1);
	await veteran.focus();
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(/\/yankee-samurai$/);
	await expect(page).toHaveTitle('Yankee Samurai | λstepweaver');
	await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
	const article = page.getByRole('article');
	await expect(article.getByRole('heading', { level: 1 })).toHaveText('Yankee Samurai');
	// The December 27 editorial revision changed the body and added publication dates.
	await expect(article.locator('p').first()).toContainText('I first encountered the term');
	await expect(article.getByText('It remains a part of who I am.', { exact: true })).toBeVisible();
	await expect(article.locator('time[datetime="2026-02-27"]')).toBeVisible();
	await expect(article.locator('time[datetime="2026-12-27"]')).toBeVisible();
	await article.getByRole('link', { name: /Back to profile/i }).click();
	await expect(veteran).toBeVisible();
});

test('unpublished project urls stay unavailable', async ({ page }) => {
	for (const slug of ['silent-auction', 'stepweaver-dev', 'not-a-real-slug']) {
		const response = await page.goto(`/work/${slug}`);
		expect(response?.status()).toBe(404);
		await expect(page.getByText('This page is not available.')).toBeVisible();
		await expect(page.getByText('Silent Auction')).toHaveCount(0);
		await expect(page.getByRole('heading', { name: 'stepweaver.dev' })).toHaveCount(0);
	}
});

test('contact rejects invalid and spam submissions and reports delivery honestly', async ({
	page
}) => {
	async function prepare(message: string, email = 'ada@example.com') {
		await page.getByLabel('Name').fill('Ada Lovelace');
		await page.getByLabel('Email').fill(email);
		await page.getByLabel('Message').fill(message);
		await page.locator('form').evaluate((form) => {
			const token = form.querySelector('input[name="cf_turnstile_response"]');
			const opened = form.querySelector('input[name="opened_at"]');
			if (token instanceof HTMLInputElement) token.value = 'XXXX.DUMMY.TOKEN.XXXX';
			if (opened instanceof HTMLInputElement) opened.value = String(Date.now() - 2000);
			if (form instanceof HTMLFormElement) form.requestSubmit();
		});
	}

	await page.goto('/contact');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Consulting inquiry');
	await expect(page.getByRole('link', { name: 'stephen@stepweaver.dev' }).first()).toHaveAttribute(
		'href',
		'mailto:stephen@stepweaver.dev'
	);
	for (const width of [390, 464, 768, 1440]) {
		await page.setViewportSize({ width, height: 900 });
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
		);
		expect(overflow).toBe(true);
		await expect(page.getByRole('button', { name: 'Send message' })).toBeVisible();
	}
	await page.setViewportSize({ width: 1280, height: 900 });

	await prepare('A workflow question.', 'not-an-email');
	await expect(page.getByRole('alert')).toContainText('Check the highlighted fields.');
	await expect(page.getByText('Your message was sent')).toHaveCount(0);

	await page.goto('/contact?intent=hire');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hiring conversation');
	await page.locator('#company_website').fill('https://spam.example', { force: true });
	await prepare('A role to discuss.');
	await expect(page.getByRole('alert')).toHaveText('The message was not sent.');
	await expect(page.getByText('Your message was sent')).toHaveCount(0);

	await page.goto('/contact?intent=general');
	await prepare('A short general note.');
	await expect(page.getByRole('status')).toHaveText(
		'Your message was sent. I will read it and reply.'
	);

	await page.goto('/contact');
	await prepare('Please fail [[force-fail]]');
	await expect(page.getByRole('alert')).toContainText('Nothing was delivered');
	await expect(page.getByText('Your message was sent')).toHaveCount(0);
});

test('the name stays on one line and the role fits two lines on a phone', async ({ page }) => {
	for (const width of [320, 390, 464]) {
		await page.setViewportSize({ width, height: 800 });
		await page.goto('/');
		await page.evaluate(() => document.fonts.ready);
		const lines = await page
			.locator('.operator-card h1, .operator-card .role')
			.evaluateAll((nodes) =>
				nodes.map((node) => {
					const style = getComputedStyle(node);
					const line = parseFloat(style.lineHeight);
					return Math.round(node.getBoundingClientRect().height / line);
				})
			);
		expect(lines).toEqual([1, 2]);
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
		);
		expect(overflow).toBe(true);
	}

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/');
	await page.evaluate(() => document.fonts.ready);
	const type = await page.evaluate(() => ({
		title: parseFloat(getComputedStyle(document.querySelector('h1')!).fontSize),
		body: parseFloat(getComputedStyle(document.body).fontSize),
		text: document.querySelector('h1')?.textContent ?? ''
	}));
	expect(Math.round(type.title)).toBe(60);
	expect(Math.round(type.body)).toBe(16);
	expect(type.text).toBe('Stephen Weaver');
});

test('old lab and play links resolve to the terminal and dice roller', async ({ page }) => {
	await page.goto('/lab');
	await expect(page).toHaveURL(/\/terminal$/);
	await expect(page.getByRole('textbox', { name: 'Command' })).toBeVisible();

	await page.goto('/lab/field-journal');
	await expect(page).toHaveURL(/\/terminal$/);

	await page.goto('/play');
	await expect(page).toHaveURL(/\/dice-roller$/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dice roller');
});

test('work explains that no case studies are public', async ({ page }) => {
	await page.goto('/work');

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('No case studies are public.');
	await expect(page.getByText('every one of them is unpublished')).toBeVisible();
	await expect(page.locator('a[href^="/work/"]')).toHaveCount(0);
});

test('home groups secondary destinations and keeps profile navigation distinct', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	await expect(page.locator('[data-ready="true"]')).toHaveCount(1);
	const explore = page.getByRole('navigation', { name: 'Explore' });
	for (const name of ['Writing', 'About', 'Contact']) {
		const link = explore.getByRole('link', { name });
		await expect(link).toBeVisible();
		await expect
			.poll(async () => (await link.boundingBox())?.height ?? 0)
			.toBeGreaterThanOrEqual(44);
	}
	const profile = page.getByRole('region', { name: 'Operator profile' });
	await expect(profile.locator('.profile-details').getByRole('link')).toHaveCount(2);
	await expect(profile.getByRole('link', { name: 'Open to work' })).toBeVisible();
	await expect(profile.getByRole('link', { name: 'Occupational Endurance Athlete' })).toBeVisible();

	const menu = page.getByRole('button', { name: 'Open navigation menu' });
	await expect(page.locator('.site-header .scheme-toggle')).toBeEnabled();
	await menu.click();
	const navigation = page.getByRole('navigation', { name: 'Mobile' });
	await navigation.getByRole('link').first().focus();
	await page.keyboard.press('Escape');
	await expect(navigation).toBeHidden();
	await expect(menu).toBeFocused();

	await page.setViewportSize({ width: 768, height: 900 });
	const columns = await page.locator('.writing-home .recent').evaluate((element) => {
		return getComputedStyle(element).gridTemplateColumns.split(' ').length;
	});
	expect(columns).toBe(3);
});
