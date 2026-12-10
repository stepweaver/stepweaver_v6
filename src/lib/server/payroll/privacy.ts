export const PAYROLL_PRIVATE_HEADERS = {
	'cache-control': 'private, no-store',
	'cdn-cache-control': 'no-store',
	vary: 'cookie',
	'x-robots-tag': 'noindex'
} as const;

export function isPayrollPath(pathname: string): boolean {
	return pathname === '/payroll' || pathname.startsWith('/payroll/');
}

/** Stamps every payroll response. Public routes are left alone. */
export function applyPayrollPrivacy(pathname: string, headers: Headers) {
	if (!isPayrollPath(pathname)) return;
	for (const [name, value] of Object.entries(PAYROLL_PRIVATE_HEADERS)) {
		headers.set(name, value);
	}
}
