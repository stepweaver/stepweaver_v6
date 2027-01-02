import { expect, test, type Page } from '@playwright/test';

const PASSPHRASE = 'e2e-payroll-passphrase';

async function signIn(page: Page) {
	await page.getByLabel('Username').fill('payroll');
	await page.getByLabel('Passphrase').fill(PASSPHRASE);
	await page.getByRole('button', { name: 'Enter' }).click();
	await expect(page.getByRole('heading', { name: 'Operational dashboard' })).toBeVisible();
	// The client sets the entry date when the form's input handlers are ready.
	await expect(page.locator('#entry-date')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
}

test('the payroll gate hides the dashboard until the passphrase is posted', async ({ page }) => {
	const leaked = await page.request.get('/payroll?password=' + PASSPHRASE);
	expect(leaked.status()).toBe(200);
	expect(leaked.headers()['cache-control']).toContain('no-store');
	const leakedHtml = await leaked.text();
	expect(leakedHtml).toContain('Passphrase');
	expect(leakedHtml).not.toContain('Operational dashboard');
	expect(leakedHtml).not.toContain('Official statements');
	expect(leakedHtml).not.toContain(PASSPHRASE);

	const data = await page.request.get('/payroll/__data.json');
	expect(data.status()).toBe(200);
	expect(data.headers()['cache-control']).toContain('no-store');
	const payload = await data.text();
	expect(payload).not.toContain('weeklyChart');
	expect(payload).not.toContain('Official statements');
	expect(payload).not.toContain('grossCents');

	await page.goto('/payroll');
	await expect(page.getByRole('heading', { name: 'Carrier payroll' })).toBeVisible();
	await expect(page.getByLabel('Passphrase')).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Operational dashboard' })).toHaveCount(0);

	await page.getByLabel('Username').fill('payroll');
	await page.getByLabel('Passphrase').fill('wrong-passphrase');
	await page.getByRole('button', { name: 'Enter' }).click();
	await expect(page.getByRole('alert')).toHaveText('That passphrase was not accepted.');
	expect(page.url()).not.toContain('wrong-passphrase');
	await expect(page.getByRole('heading', { name: 'Operational dashboard' })).toHaveCount(0);

	await signIn(page);
	await expect(page.getByRole('navigation', { name: 'Carrier workspace' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Timecard' })).toBeVisible();
	await expect(page.getByRole('columnheader', { name: 'BT', exact: true })).toBeVisible();
	await expect(page.getByRole('columnheader', { name: 'ET', exact: true })).toBeVisible();
	await expect(page.getByText('VIRTUAL TIMECARD')).toBeVisible();
	await expect(page.getByText('USPS reported')).toHaveCount(0);
	expect(page.url()).not.toContain(PASSPHRASE);
	const opened = await page.request.get('/payroll/__data.json');
	expect(await opened.text()).toContain('weeklyChart');

	const weekNav = page.getByRole('navigation', { name: 'Service week navigation' });
	await expect(weekNav).toBeVisible();
	await expect(weekNav.getByRole('link', { name: 'Previous service week' })).toBeVisible();
	await expect(weekNav.getByRole('link', { name: 'Current service week' })).toBeVisible();
	await expect(weekNav.getByRole('link', { name: 'Next service week' })).toBeVisible();
	const payBreakdown = page.getByLabel('Weekly pay classifications');
	await expect(payBreakdown).toBeVisible();
	await expect(payBreakdown.getByText('Straight time')).toBeVisible();
	await expect(payBreakdown.getByText('Penalty overtime')).toBeVisible();

	const noteDay = page.getByRole('button', { name: /Sat 11-28/i });
	await expect(noteDay).toBeVisible();
	await expect(noteDay.getByLabel('Private note')).toBeVisible();
	await expect(page.getByText('Private Notes.')).toHaveCount(0);
	await noteDay.click();
	await expect(page.getByText('Private Notes.')).toBeVisible();
	await expect(
		page.getByText('Fixture private note for steward review.', { exact: true })
	).toBeVisible();
	await expect(page.getByRole('button', { name: 'Share shift' })).toBeVisible();
	await expect(page.locator('.day-detail form[action="?/saveCrossCraft"]')).toHaveCount(0);
	await expect(page.locator('.day-detail form[action="?/saveFieldJournal"]')).toHaveCount(0);
	await expect(page.locator('.day-detail form[action="?/savePrivateNote"]')).toHaveCount(0);

	await weekNav.getByRole('link', { name: 'Previous service week' }).click();
	await expect(page).toHaveURL(/view=timecard&week=/);
	await expect(page.getByText('VIRTUAL TIMECARD')).toBeVisible();
	await page.getByRole('link', { name: 'Current service week' }).click();
	await expect(page).toHaveURL(/view=timecard(?!&week=)/);

	await page.getByRole('button', { name: 'Log out' }).click();
	await expect(page.getByRole('heading', { name: 'Carrier payroll' })).toBeVisible();
	const closed = await page.request.get('/payroll/__data.json');
	const closedBody = await closed.text();
	expect(closedBody).not.toContain('weeklyChart');
	expect(closedBody).not.toContain('Fixture private note');
	expect(closedBody).not.toContain('privateNotes');
});

test('private note writes require an open session and csrf', async ({ page }) => {
	const unauthorized = await page.request.post('/payroll?/savePrivateNote', {
		headers: { origin: 'http://localhost:4173' },
		form: {
			pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
			note: 'should not persist'
		},
		maxRedirects: 0
	});
	const closedBody = await unauthorized.text();
	expect(closedBody).toMatch(/"type":"(redirect|failure)"/);
	expect(closedBody).not.toContain('should not persist');

	await page.goto('/payroll');
	await signIn(page);

	const missingCsrf = await page.request.post('/payroll?/savePrivateNote', {
		headers: { origin: 'http://localhost:4173' },
		form: {
			pageId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
			note: 'should not persist'
		},
		maxRedirects: 0
	});
	const body = await missingCsrf.text();
	expect(body).toContain('"type":"failure"');
	expect(body).toContain('"status":403');
	expect(body).toContain('The form expired. Reload and try again.');
});

test('a payroll login without the csrf token does not open the dashboard', async ({ page }) => {
	const response = await page.request.post('/payroll?/login', {
		headers: { origin: 'http://localhost:4173' },
		form: { username: 'payroll', password: PASSPHRASE },
		maxRedirects: 0
	});
	const body = await response.text();
	expect(body).toContain('"type":"failure"');
	expect(body).toContain('"status":403');
	expect(body).toContain('The form expired. Reload and try again.');
	expect(body).not.toContain('Annual gross projection');
	expect(body).not.toContain(PASSPHRASE);
	expect(response.headers()['set-cookie'] ?? '').not.toContain('payroll_session');

	await page.goto('/payroll');
	await expect(page.getByRole('heading', { name: 'Carrier payroll' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Operational dashboard' })).toHaveCount(0);
});

test('journal measurements are entered without a publication toggle', async ({ page }) => {
	await page.goto('/payroll');
	await signIn(page);
	const miles = page.getByLabel('Miles walked (optional)');
	const weight = page.getByLabel('Weight lbs (optional)');

	await expect(page.locator('#entry-publish')).toHaveCount(0);
	await expect(page.getByLabel('Work performed', { exact: true })).toHaveCount(1);
	await expect(page.getByLabel('Private note (optional)')).toHaveCount(1);
	await miles.fill('12.5');
	await weight.fill('190');
	await expect(miles).toHaveValue('12.5');
	await expect(weight).toHaveValue('190');
	await expect(page.getByText(/journal totals update automatically/i)).toBeVisible();
});

test('earnings history stays collapsed and opens newest first', async ({ page }) => {
	await page.goto('/payroll');
	await signIn(page);
	await page.getByRole('link', { name: 'Earnings' }).click();

	for (const section of ['weekly-chart', 'annual-chart']) {
		const history = page.locator(`[aria-labelledby="${section}"] details`);
		const table = history.locator('table');
		await expect(table).not.toBeVisible();
		await history.locator('summary').click();
		await expect(table).toBeVisible();
		const weeks = await table.locator('tbody tr td:first-child').allTextContents();
		expect(weeks.length).toBeGreaterThan(1);
		expect(weeks).toEqual([...weeks].sort().reverse());
	}
	await expect(page.getByText('Amazon delivery is the type of work', { exact: false })).toHaveCount(
		0
	);
	await expect(
		page
			.locator('details')
			.filter({ has: page.locator('summary', { hasText: 'Pay settings' }) })
			.first()
	).not.toHaveAttribute('open', '');
});

test('paid leave can be recorded without a tour or alongside work', async ({ page }) => {
	await page.goto('/payroll');
	await signIn(page);
	const leave = page.getByLabel('Paid leave hours', { exact: true });
	const leaveOnly = page.getByLabel('Paid leave only (annual or sick)');
	await expect(leave).toHaveValue('');
	await leaveOnly.check();
	await expect(leave).toHaveValue('8');
	await expect(page.getByLabel('Begin Tour (BT)')).toBeDisabled();
	await expect(page.getByLabel('End Tour (ET)')).toBeDisabled();
	await expect(page.getByLabel('Miles walked (optional)')).toBeDisabled();
	await expect(page.getByLabel('Work performed', { exact: true })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Add paid leave' })).toBeEnabled();
	await leave.fill('4.5');
	await expect(leave).toHaveValue('4.5');
	await leaveOnly.uncheck();
	await expect(page.getByLabel('Begin Tour (BT)')).toBeEnabled();
	await expect(leave).toHaveValue('');
	await leave.fill('2');
	await expect(leave).toHaveValue('2');
	await expect(page.getByRole('button', { name: 'Add tour', exact: true })).toBeEnabled();
});

test('private audit exports a CSV and remains usable on narrow screens', async ({ page }) => {
	const closed = await page.request.get('/payroll/__data.json');
	expect(await closed.text()).not.toContain('auditCsv');
	await page.goto('/payroll');
	await signIn(page);
	await page.getByRole('link', { name: 'Earnings' }).click();
	const audit = page
		.locator('details')
		.filter({ has: page.locator('summary', { hasText: 'Pay period audit' }) });
	await audit.locator('summary').click();
	await expect(audit.getByRole('columnheader', { name: 'Journal gross' })).toBeVisible();
	await expect(audit.getByRole('columnheader', { name: 'Official gross' })).toBeVisible();
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(audit.getByRole('button', { name: 'Export audit CSV' })).toBeVisible();
	const download = page.waitForEvent('download');
	await audit.getByRole('button', { name: 'Export audit CSV' }).click();
	expect((await download).suggestedFilename()).toBe('pay-period-audit.csv');
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
		true
	);
});
