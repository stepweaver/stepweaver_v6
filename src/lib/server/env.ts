import { dev } from '$app/environment';

/**
 * Credentials and source switches the browser suite must control itself.
 * Wrangler copies `.env` into platform bindings and ignores process.env unless
 * asked, so an empty Playwright variable would otherwise lose to a local secret.
 * Production builds compile `dev` to false, which makes this isolation unreachable.
 */
const ISOLATED_SERVICE_KEYS = new Set([
	'NOTION_API_KEY',
	'NOTION_BLOG_DB_ID',
	'NOTION_CARRIER_JOURNAL_DB_ID',
	'NOTION_CARRIER_PAY_RATES_DB_ID',
	'WRITING_SOURCE',
	'JOURNAL_SOURCE',
	'TURNSTILE_SECRET_KEY',
	'CONTACT_FROM_EMAIL',
	'CONTACT_TO_EMAIL',
	'CONTACT_EMAIL_ADAPTER',
	'OPENWEATHER_API_KEY',
	'WEATHER_SOURCE',
	'GROQ_API_KEY',
	'OPENAI_API_KEY',
	'GROQ_MODEL',
	'OPENAI_MODEL',
	'LAMBDA_CHAT',
	'PAYROLL_RATE_TABLE',
	'PAYROLL_ACCESS_KEY',
	'PAYROLL_SESSION_SECRET',
	'PAYROLL_HISTORY',
	'PAYROLL_HISTORY_FILE',
	'CARRIER_CYCLE_AUTHORITY',
	'CARRIER_CYCLE_STATE_FILE'
]);

export function serviceIsolationEnabled(devMode = dev): boolean {
	return devMode && process.env.STEPWEAVER_E2E === '1';
}

function configured(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined;
	const trimmed = value.trim();
	return trimmed || undefined;
}

export function readServerEnv(
	platform: App.Platform | undefined,
	key: string,
	options?: { isolated?: boolean }
): string | undefined {
	const isolated = options?.isolated ?? serviceIsolationEnabled();
	if (isolated && ISOLATED_SERVICE_KEYS.has(key)) return configured(process.env[key]);
	const record = platform?.env as unknown as Record<string, unknown> | undefined;
	return configured(record?.[key]) ?? configured(process.env[key]);
}

export function writingRequestFromPlatform(platform: App.Platform | undefined) {
	return {
		source: readServerEnv(platform, 'WRITING_SOURCE'),
		apiKey: readServerEnv(platform, 'NOTION_API_KEY'),
		databaseId: readServerEnv(platform, 'NOTION_BLOG_DB_ID'),
		cache: platform?.env?.WRITING_CACHE,
		waitUntil: platform?.ctx
			? (promise: Promise<unknown>) => platform.ctx.waitUntil(promise)
			: undefined
	};
}

export function journalRequestFromPlatform(platform: App.Platform | undefined) {
	return {
		source: readServerEnv(platform, 'JOURNAL_SOURCE'),
		apiKey: readServerEnv(platform, 'NOTION_API_KEY'),
		databaseId: readServerEnv(platform, 'NOTION_CARRIER_JOURNAL_DB_ID'),
		cache: platform?.env?.WRITING_CACHE,
		waitUntil: platform?.ctx
			? (promise: Promise<unknown>) => platform.ctx.waitUntil(promise)
			: undefined
	};
}

export function payrollRequestFromPlatform(platform: App.Platform | undefined) {
	const historyKv = platform?.env?.PAYROLL_HISTORY_KV;
	return {
		...journalRequestFromPlatform(platform),
		rateTable: readServerEnv(platform, 'PAYROLL_RATE_TABLE'),
		payRatesDatabaseId: readServerEnv(platform, 'NOTION_CARRIER_PAY_RATES_DB_ID'),
		history: readServerEnv(platform, 'PAYROLL_HISTORY'),
		historyFile: readServerEnv(platform, 'PAYROLL_HISTORY_FILE'),
		historyStore: historyKv ? { get: (key: string) => historyKv.get(key) } : undefined
	};
}

/** Private CarrierCycle schedule / hold-down state. Shares PAYROLL_HISTORY_KV until the object is authoritative. */
export function carrierCycleRequestFromPlatform(platform: App.Platform | undefined) {
	const historyKv = platform?.env?.PAYROLL_HISTORY_KV;
	const authority = readServerEnv(platform, 'CARRIER_CYCLE_AUTHORITY');
	const namespace = platform?.env?.CARRIER_CYCLE_STORE;
	const stub = namespace?.getByName('carrier-cycle-private');
	return {
		source: readServerEnv(platform, 'JOURNAL_SOURCE'),
		stateFile: readServerEnv(platform, 'CARRIER_CYCLE_STATE_FILE'),
		authorityMode:
			authority === 'durable-object' ? ('durable-object' as const) : ('legacy' as const),
		store: historyKv
			? {
					get: (key: string) => historyKv.get(key),
					put: (key: string, value: string) => historyKv.put(key, value)
				}
			: undefined,
		durable: stub
			? {
					read: () => Promise.resolve(stub.read()),
					commit: (baseRevision: number, payload: string) =>
						Promise.resolve(stub.commit(baseRevision, payload))
				}
			: undefined
	};
}
