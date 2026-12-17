import { afterEach, describe, expect, it } from 'vitest';
import { clearMemoryRateLimit } from '$lib/server/contact/rate-limit';
import {
	csrfAccepted,
	issueSignedToken,
	passphraseMatches,
	PAYROLL_DEV_LOGIN_LIMIT,
	PAYROLL_LOGIN_WINDOW_MS,
	PAYROLL_SESSION_SECONDS,
	payrollLoginDecision,
	resolvePayrollGate,
	signedTokenValid
} from './access';

const SECRET = 'session-secret-with-enough-length';
const PASSPHRASE = 'correct horse battery staple';

describe('payroll access gateway', () => {
	afterEach(() => clearMemoryRateLimit());

	it('compares the passphrase without treating a bearer header as a session', async () => {
		expect(await passphraseMatches(PASSPHRASE, PASSPHRASE)).toBe(true);
		expect(await passphraseMatches(PASSPHRASE, `Bearer ${PASSPHRASE}`)).toBe(false);
		expect(await passphraseMatches(PASSPHRASE, PASSPHRASE.slice(0, -1))).toBe(false);
		expect(await passphraseMatches(undefined, PASSPHRASE)).toBe(false);
		expect(await passphraseMatches(PASSPHRASE, '')).toBe(false);
	});

	it('closes the gate when either secret is missing, including in what used to be a dev bypass', async () => {
		const now = 1_700_000_000;
		const session = await issueSignedToken(SECRET, now, PAYROLL_SESSION_SECONDS);
		expect(
			await resolvePayrollGate({
				accessKey: undefined,
				sessionSecret: SECRET,
				sessionCookie: session,
				nowSeconds: now + 1
			})
		).toBe('closed');
		expect(
			await resolvePayrollGate({
				accessKey: PASSPHRASE,
				sessionSecret: undefined,
				sessionCookie: undefined,
				nowSeconds: now
			})
		).toBe('closed');
		expect(
			await resolvePayrollGate({
				accessKey: PASSPHRASE,
				sessionSecret: SECRET,
				sessionCookie: undefined,
				nowSeconds: now
			})
		).toBe('login');
		expect(
			await resolvePayrollGate({
				accessKey: PASSPHRASE,
				sessionSecret: SECRET,
				sessionCookie: session,
				nowSeconds: now + 1
			})
		).toBe('open');
	});

	it('rejects an expired, extended, or edited session', async () => {
		const now = 1_700_000_000;
		const session = await issueSignedToken(SECRET, now, PAYROLL_SESSION_SECONDS);
		expect(
			await signedTokenValid(
				SECRET,
				session,
				now + PAYROLL_SESSION_SECONDS,
				PAYROLL_SESSION_SECONDS
			)
		).toBe(false);
		expect(await signedTokenValid(SECRET, session, now - 10, PAYROLL_SESSION_SECONDS)).toBe(false);
		const [version, exp, nonce, signature] = session.split('.');
		// The first base64url character always represents actual signature bits.
		const replacement = signature?.startsWith('a') ? 'b' : 'a';
		const edited = `${version}.${exp}.${nonce}.${replacement}${signature?.slice(1)}`;
		expect(await signedTokenValid(SECRET, edited, now + 1, PAYROLL_SESSION_SECONDS)).toBe(false);
		expect(
			await signedTokenValid(
				'other-secret-with-enough-length',
				session,
				now + 1,
				PAYROLL_SESSION_SECONDS
			)
		).toBe(false);
	});

	it('accepts a csrf token only when it matches the signed cookie', async () => {
		const now = 1_700_000_000;
		const token = await issueSignedToken(SECRET, now, PAYROLL_SESSION_SECONDS);
		expect(await csrfAccepted(SECRET, token, token, now + 1)).toBe(true);
		expect(await csrfAccepted(SECRET, token, `${token}x`, now + 1)).toBe(false);
		expect(await csrfAccepted(SECRET, undefined, token, now + 1)).toBe(false);
	});

	it('limits login attempts and fails closed in production without the binding', async () => {
		for (let attempt = 0; attempt < PAYROLL_DEV_LOGIN_LIMIT; attempt += 1) {
			expect(
				await payrollLoginDecision({
					devMode: true,
					clientAddress: '203.0.113.8',
					now: 1_000
				})
			).toBe('ok');
		}
		expect(
			await payrollLoginDecision({
				devMode: true,
				clientAddress: '203.0.113.8',
				now: 1_000 + PAYROLL_LOGIN_WINDOW_MS - 1
			})
		).toBe('limited');
		expect(
			await payrollLoginDecision({
				devMode: false,
				clientAddress: '203.0.113.9',
				limiter: null
			})
		).toBe('unavailable');
		expect(
			await payrollLoginDecision({
				devMode: false,
				clientAddress: null,
				limiter: { limit: async () => ({ success: true }) }
			})
		).toBe('unavailable');
		expect(
			await payrollLoginDecision({
				devMode: false,
				clientAddress: '203.0.113.10',
				limiter: { limit: async () => ({ success: false }) }
			})
		).toBe('limited');
	});
});
