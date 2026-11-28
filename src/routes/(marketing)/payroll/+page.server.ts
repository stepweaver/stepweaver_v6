import { error } from '@sveltejs/kit';
import { payrollRequestFromPlatform } from '$lib/server/env';
import { loadPayroll } from '$lib/server/payroll/load';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ platform, request, setHeaders }) => {
	setHeaders({
		'cache-control': 'private, no-store',
		'x-robots-tag': 'noindex'
	});
	const payroll = await loadPayroll(
		payrollRequestFromPlatform(platform, request.headers.get('authorization'))
	);
	if (payroll.status === 'hidden') error(404, 'Not found');
	return { payroll };
};
