import { BodyTimeoutError, readBoundedBody } from '$lib/server/security/bounded-body';
import { getServiceOffer, readCampaign } from '$lib/data/service-offers';
import { identity } from '$lib/data/identity';
import { createMockMailer, renderContactMail, type Mailer, type OutboundMail } from './mail';
import { allowMemoryRateLimit, CONTACT_RATE_LIMIT, CONTACT_RATE_WINDOW_MS } from './rate-limit';
import { validateContactFields } from './schema';
import { turnstileHostnames, turnstileTestFixtureAccepts, verifyTurnstileToken } from './turnstile';

const MAX_BODY = 20_000;
const MIN_AGE_MS = 400;

export type ContactEnv = {
	turnstileSecret?: string;
	email?: { send(mail: OutboundMail): Promise<EmailSendResult> };
	from?: string;
	to?: string;
	adapter?: string;
};

export type ContactBody = {
	success: boolean;
	message: string;
	fieldErrors: Partial<Record<'name' | 'email' | 'message' | 'intent', string>>;
	values: { name: string; email: string; message: string; intent: string };
};

export type ContactSubmission =
	{ ok: true; status: 200; body: ContactBody } | { ok: false; status: number; body: ContactBody };

type RateLimiter = {
	limit(options: { key: string }): Promise<{ success: boolean }>;
};

const sharedMock = createMockMailer();

function failure(
	status: number,
	message: string,
	values: ContactBody['values'],
	fieldErrors: ContactBody['fieldErrors'] = {}
): ContactSubmission {
	return { ok: false, status, body: { success: false, message, fieldErrors, values } };
}

function read(form: FormData, key: string): string {
	const value = form.get(key);
	return typeof value === 'string' ? value : '';
}

export function originAllowed(request: Request, dev: boolean): boolean {
	const origin = request.headers.get('origin');
	if (!origin) return dev;
	try {
		const originUrl = new URL(origin);
		const requestUrl = new URL(request.url);
		if (originUrl.origin === requestUrl.origin) return true;
		if (dev && (originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1')) {
			return true;
		}
	} catch {
		return false;
	}
	return false;
}

export async function submitContact(input: {
	request: Request;
	clientAddress: string;
	dev: boolean;
	env: ContactEnv;
	now?: number;
	rateLimiter?: RateLimiter | null;
	mailer?: Mailer;
	verifyTurnstile?: (token: string, ip: string, secret: string) => Promise<boolean>;
}): Promise<ContactSubmission> {
	const now = input.now ?? Date.now();
	if (!originAllowed(input.request, input.dev)) {
		return failure(403, 'The message was not sent.', emptyValues());
	}
	const length = Number(input.request.headers.get('content-length') ?? '0');
	if (Number.isFinite(length) && length > MAX_BODY) {
		return failure(413, 'The message is too large.', emptyValues());
	}
	const limitStatus = await rateLimited(input, now);
	if (limitStatus === 429) {
		return failure(
			429,
			'Too many messages from this network. Try again in a minute.',
			emptyValues()
		);
	}
	if (limitStatus === 503) {
		return failure(
			503,
			'The contact form is not available because rate limiting is not configured.',
			emptyValues()
		);
	}

	let form: FormData;
	try {
		const bytes = await readBoundedBody(input.request, MAX_BODY);
		form = await new Response(bytes, { headers: input.request.headers }).formData();
	} catch (error) {
		if (error instanceof RangeError) {
			return failure(413, 'The message is too large.', emptyValues());
		}
		if (error instanceof BodyTimeoutError) {
			return failure(408, 'The message was not sent.', emptyValues());
		}
		return failure(400, 'The message was not sent.', emptyValues());
	}

	const values = {
		name: read(form, 'name'),
		email: read(form, 'email'),
		message: read(form, 'message'),
		intent: read(form, 'intent')
	};
	const size = Object.values(values).reduce((total, value) => total + value.length, 0);
	if (size > MAX_BODY) return failure(413, 'The message is too large.', values);

	const parsed = validateContactFields(values);
	if (!parsed.value) {
		return failure(400, 'Check the highlighted fields.', values, parsed.fieldErrors);
	}

	if (read(form, 'company_website').trim()) {
		return failure(400, 'The message was not sent.', values);
	}

	const opened = Number(read(form, 'opened_at'));
	if (!Number.isFinite(opened) || opened <= 0 || opened > now + 5000 || now - opened < MIN_AGE_MS) {
		return failure(400, 'The message was not sent.', values);
	}

	const secret = input.env.turnstileSecret?.trim();
	if (!secret) {
		return failure(
			503,
			'The contact form is not available because the bot check is not configured.',
			values
		);
	}
	const token = read(form, 'cf_turnstile_response').trim();
	if (!token) return failure(403, 'The bot check did not pass. Try again.', values);
	const passed = await botCheckPassed(input, token, secret);
	if (!passed) return failure(403, 'The bot check did not pass. Try again.', values);

	const mailer = input.mailer ?? resolveMailer(input.dev, input.env);
	if (!mailer) {
		return failure(
			503,
			`The contact form cannot send mail until the email provider is configured. Write to ${identity.email}.`,
			values
		);
	}

	const context =
		parsed.value.intent === 'consult'
			? {
					service: getServiceOffer(read(form, 'service')),
					campaign: readCampaign((key) => form.get(key))
				}
			: undefined;
	const content = renderContactMail(parsed.value, context);
	try {
		await mailer.send({
			from: input.env.from?.trim() || 'mock@stepweaver.dev',
			to: input.env.to?.trim() || identity.email,
			replyTo: parsed.value.email,
			...content
		});
	} catch (error) {
		const code =
			error instanceof Error && 'code' in error && typeof error.code === 'string'
				? error.code
				: undefined;

		console.error('Contact email send failed', {
			code,
			errorType: error instanceof Error ? error.name : 'UnknownError'
		});

		return failure(502, 'The message was not sent. Nothing was delivered.', values);
	}

	return {
		ok: true,
		status: 200,
		body: {
			success: true,
			message: 'Your message was sent. I will read it and reply.',
			fieldErrors: {},
			values: { name: '', email: '', message: '', intent: parsed.value.intent }
		}
	};
}

async function botCheckPassed(
	input: {
		request: Request;
		clientAddress: string;
		dev: boolean;
		verifyTurnstile?: (token: string, ip: string, secret: string) => Promise<boolean>;
	},
	token: string,
	secret: string
): Promise<boolean> {
	const ip = input.clientAddress || 'unknown';
	if (input.verifyTurnstile) return input.verifyTurnstile(token, ip, secret);
	if (turnstileTestFixtureAccepts(input.dev, token, secret)) return true;
	return verifyTurnstileToken(token, ip, secret, {
		hostnames: turnstileHostnames(new URL(input.request.url).hostname, input.dev),
		action: 'contact'
	});
}

function emptyValues(): ContactBody['values'] {
	return { name: '', email: '', message: '', intent: 'consult' };
}

async function rateLimited(
	input: { dev: boolean; clientAddress: string; rateLimiter?: RateLimiter | null },
	now: number
): Promise<429 | 503 | null> {
	const key = `contact:${input.clientAddress || 'unknown'}`;
	if (input.rateLimiter) {
		try {
			const outcome = await input.rateLimiter.limit({ key });
			return outcome.success ? null : 429;
		} catch {
			return 503;
		}
	}
	if (!input.dev) return 503;
	return allowMemoryRateLimit(key, CONTACT_RATE_LIMIT, CONTACT_RATE_WINDOW_MS, now) ? null : 429;
}

function resolveMailer(dev: boolean, env: ContactEnv): Mailer | null {
	if (env.adapter?.trim().toLowerCase() === 'mock') {
		if (!dev) return null;
		return sharedMock;
	}
	const email = env.email;
	if (!email || !env.from?.trim() || !env.to?.trim()) return null;
	return {
		async send(mail) {
			await email.send(mail);
		}
	};
}
