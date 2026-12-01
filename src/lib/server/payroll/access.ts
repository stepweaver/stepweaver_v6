import { allowMemoryRateLimit } from '$lib/server/contact/rate-limit';

export const PAYROLL_SESSION_COOKIE = 'payroll_session';
export const PAYROLL_CSRF_COOKIE = 'payroll_csrf';
export const PAYROLL_NOTICE_COOKIE = 'payroll_notice';
export const PAYROLL_COOKIE_PATH = '/payroll';
/** Absolute session lifetime. A stolen cookie is not revoked before this. */
export const PAYROLL_SESSION_SECONDS = 8 * 60 * 60;
export const PAYROLL_LOGIN_LIMIT = 5;
/** Shared local/e2e vite processes post many logins; production still uses the binding or fails closed. */
export const PAYROLL_DEV_LOGIN_LIMIT = 100;
export const PAYROLL_LOGIN_WINDOW_MS = 60_000;

const TEXT = new TextEncoder();

export type PayrollGate = 'closed' | 'login' | 'open';

export type PayrollLimiter = {
	limit(options: { key: string }): Promise<{ success: boolean }>;
};

export function payrollCookieOptions(maxAge: number, secure = true) {
	return {
		path: PAYROLL_COOKIE_PATH,
		httpOnly: true,
		// WebKit/Safari will not persist Secure cookies on http://localhost.
		secure,
		sameSite: 'strict' as const,
		maxAge
	};
}

function timingSafeEqual(left: Uint8Array, right: Uint8Array): boolean {
	if (left.length !== right.length) return false;
	let mismatch = 0;
	for (let index = 0; index < left.length; index += 1) {
		mismatch |= left[index]! ^ right[index]!;
	}
	return mismatch === 0;
}

function encode(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function decode(value: string): Uint8Array | null {
	if (!/^[A-Za-z0-9_-]{1,256}$/.test(value)) return null;
	const padded =
		value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4);
	try {
		const binary = atob(padded);
		const bytes = new Uint8Array(binary.length);
		for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
		return bytes;
	} catch {
		return null;
	}
}

async function hmac(secret: string, message: string): Promise<Uint8Array> {
	const key = await crypto.subtle.importKey(
		'raw',
		TEXT.encode(secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
	return new Uint8Array(await crypto.subtle.sign('HMAC', key, TEXT.encode(message)));
}

async function digest(value: string): Promise<Uint8Array> {
	return new Uint8Array(await crypto.subtle.digest('SHA-256', TEXT.encode(value)));
}

/**
 * Compares SHA-256 digests so the check does not stop early on a shorter passphrase.
 * The digest is not the session key. Signing uses PAYROLL_SESSION_SECRET.
 */
export async function passphraseMatches(
	secret: string | undefined,
	supplied: string
): Promise<boolean> {
	if (!secret || supplied.length === 0 || supplied.length > 200) return false;
	const [left, right] = await Promise.all([digest(secret), digest(supplied)]);
	return timingSafeEqual(left, right);
}

export async function issueSignedToken(
	secret: string,
	nowSeconds: number,
	ttlSeconds: number
): Promise<string> {
	const exp = nowSeconds + ttlSeconds;
	const nonce = encode(crypto.getRandomValues(new Uint8Array(16)));
	const message = `v1.${exp}.${nonce}`;
	const signature = encode(await hmac(secret, message));
	return `${message}.${signature}`;
}

export async function signedTokenValid(
	secret: string | undefined,
	token: string | undefined,
	nowSeconds: number,
	ttlSeconds: number
): Promise<boolean> {
	if (!secret || !token) return false;
	const parts = token.split('.');
	if (parts.length !== 4) return false;
	const [version, expText, nonce, signature] = parts;
	if (version !== 'v1' || !expText || !nonce || !signature) return false;
	if (!/^\d{1,12}$/.test(expText) || !/^[A-Za-z0-9_-]{16,64}$/.test(nonce)) return false;
	const exp = Number(expText);
	if (!Number.isSafeInteger(exp) || exp <= nowSeconds || exp > nowSeconds + ttlSeconds)
		return false;
	const supplied = decode(signature);
	if (!supplied) return false;
	const expected = await hmac(secret, `v1.${exp}.${nonce}`);
	return timingSafeEqual(expected, supplied);
}

/**
 * Development mode is not an input. A missing secret closes the gate in every environment.
 */
export async function resolvePayrollGate(options: {
	accessKey: string | undefined;
	sessionSecret: string | undefined;
	sessionCookie: string | undefined;
	nowSeconds: number;
}): Promise<PayrollGate> {
	if (!options.accessKey || !options.sessionSecret) return 'closed';
	const open = await signedTokenValid(
		options.sessionSecret,
		options.sessionCookie,
		options.nowSeconds,
		PAYROLL_SESSION_SECONDS
	);
	return open ? 'open' : 'login';
}

export async function csrfAccepted(
	secret: string | undefined,
	cookie: string | undefined,
	field: string | undefined,
	nowSeconds: number
): Promise<boolean> {
	if (!secret || !cookie || !field) return false;
	const [left, right] = await Promise.all([digest(cookie), digest(field)]);
	if (!timingSafeEqual(left, right)) return false;
	return signedTokenValid(secret, cookie, nowSeconds, PAYROLL_SESSION_SECONDS);
}

/**
 * Production without the rate-limit binding fails closed.
 * The binding is approximate and per location, so the passphrase still has to be unguessable.
 */
export async function payrollLoginDecision(options: {
	devMode: boolean;
	clientAddress: string | null;
	limiter?: PayrollLimiter | null;
	now?: number;
}): Promise<'ok' | 'limited' | 'unavailable'> {
	if (!options.clientAddress) return 'unavailable';
	try {
		if (options.limiter) {
			const result = await options.limiter.limit({ key: options.clientAddress });
			return result.success ? 'ok' : 'limited';
		}
		if (!options.devMode) return 'unavailable';
		return allowMemoryRateLimit(
			`payroll-login:${options.clientAddress}`,
			options.devMode ? PAYROLL_DEV_LOGIN_LIMIT : PAYROLL_LOGIN_LIMIT,
			PAYROLL_LOGIN_WINDOW_MS,
			options.now ?? Date.now()
		)
			? 'ok'
			: 'limited';
	} catch {
		return 'unavailable';
	}
}
