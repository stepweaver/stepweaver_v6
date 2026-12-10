import { describe, expect, it } from 'vitest';
import { applyPayrollPrivacy, isPayrollPath, PAYROLL_PRIVATE_HEADERS } from './privacy';

describe('payroll privacy headers', () => {
	it('stamps payroll responses and leaves public routes cacheable by this policy', () => {
		const payroll = new Headers({ 'cache-control': 'public, max-age=60' });
		applyPayrollPrivacy('/payroll', payroll);
		expect(payroll.get('cache-control')).toBe(PAYROLL_PRIVATE_HEADERS['cache-control']);
		expect(payroll.get('cdn-cache-control')).toBe('no-store');
		expect(payroll.get('x-robots-tag')).toBe('noindex');

		const data = new Headers();
		applyPayrollPrivacy('/payroll/__data.json', data);
		expect(data.get('cache-control')).toContain('no-store');
		expect(data.get('cache-control')).toContain('private');

		const home = new Headers({ 'cache-control': 'public, max-age=60' });
		applyPayrollPrivacy('/', home);
		expect(home.get('cache-control')).toBe('public, max-age=60');
		expect(home.get('cdn-cache-control')).toBeNull();
		expect(isPayrollPath('/payroll-public')).toBe(false);
		expect(isPayrollPath('/field-journal')).toBe(false);
	});
});
