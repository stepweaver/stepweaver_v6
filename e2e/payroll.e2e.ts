import { expect, test } from '@playwright/test';

const PASSPHRASE = 'e2e-payroll-passphrase';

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

	await page.getByLabel('Passphrase').fill(PASSPHRASE);
	await page.getByRole('button', { name: 'Enter' }).click();
	await expect(page.getByRole('heading', { name: 'Operational dashboard' })).toBeVisible();
	await expect(page.getByRole('navigation', { name: 'Carrier workspace' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Timecard' })).toBeVisible();
	await expect(page.getByRole('columnheader', { name: 'BT', exact: true })).toBeVisible();
	await expect(page.getByRole('columnheader', { name: 'ET', exact: true })).toBeVisible();
	await expect(page.getByText('VIRTUAL TIMECARD')).toBeVisible();
	await expect(page.getByText('USPS reported')).toHaveCount(0);
	expect(page.url()).not.toContain(PASSPHRASE);
	const opened = await page.request.get('/payroll/__data.json');
	expect(await opened.text()).toContain('weeklyChart');

	await page.getByRole('button', { name: 'Log out' }).click();
	await expect(page.getByRole('heading', { name: 'Carrier payroll' })).toBeVisible();
	const closed = await page.request.get('/payroll/__data.json');
	expect(await closed.text()).not.toContain('weeklyChart');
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
