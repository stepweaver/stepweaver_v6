import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { dev } from '$app/environment';
import { localCalendarDay } from '$lib/journal/mileage';
import {
	NotionIncompleteError,
	NotionRequestError,
	queryNotionDatabase,
	type NotionFetcher
} from '$lib/server/writing/notion';
import { within } from '$lib/server/writing/cache';
import { payrollAccessGranted } from './access';
import { fixturePayrollRecords, FIXTURE_PAY_SCHEDULE, PAYROLL_FIXTURE_TODAY } from './fixture';
import { parseOfficialPayroll, type OfficialPayroll } from './history';
import { PAYROLL_PROPERTY_NAMES, parsePayrollPages } from './notion';
import {
	CARRIER_PAY_RULES,
	parseRateTable,
	type PayrollSchedule,
	type RateEntry
} from './parameters';
import { PAY_RATE_PROPERTY_NAMES, parsePayRatePages } from './rates';
import { presentProjection, type PayrollView } from './present';
import { projectEarnings } from './project';

export type PayrollPage =
	| { status: 'hidden' }
	| { status: 'unconfigured' }
	| { status: 'unavailable' }
	| { status: 'empty'; view: PayrollView }
	| { status: 'ok'; view: PayrollView };

export type PayrollRequest = {
	source?: string;
	apiKey?: string;
	databaseId?: string;
	payRatesDatabaseId?: string;
	fetcher?: NotionFetcher;
	rateTable?: string;
	history?: string;
	historyFile?: string;
	accessKey?: string;
	authorization?: string | null;
	devMode?: boolean;
	allowFixture?: boolean;
	today?: string;
};

const ALL_ROWS = {
	or: [
		{ property: 'Date', date: { is_not_empty: true } },
		{ property: 'Date', date: { is_empty: true } }
	]
} as const;

const ALL_RATES = {
	or: [
		{ property: 'Effective Date', date: { is_not_empty: true } },
		{ property: 'Effective Date', date: { is_empty: true } }
	]
} as const;

function logFailure(error: unknown): void {
	if (error instanceof NotionRequestError) {
		console.error(error.operation, error.status);
		return;
	}
	if (error instanceof NotionIncompleteError) {
		console.error(error.operation);
		return;
	}
	console.error('payroll');
}

function loadHistory(request: PayrollRequest): {
	history: OfficialPayroll | null;
	failed: boolean;
} {
	const inline = request.history?.trim();
	if (inline) {
		const history = parseOfficialPayroll(inline);
		return history ? { history, failed: false } : { history: null, failed: true };
	}
	const file = request.historyFile?.trim();
	if (!file) return { history: null, failed: false };
	try {
		const history = parseOfficialPayroll(readFileSync(resolve(file), 'utf8'));
		return history ? { history, failed: false } : { history: null, failed: true };
	} catch {
		return { history: null, failed: true };
	}
}

function historySchedule(history: OfficialPayroll): PayrollSchedule {
	return { rules: CARRIER_PAY_RULES, rates: history.rates, origin: 'history' };
}

function tableSchedule(rateTable: string | undefined): PayrollSchedule | null {
	const rates = parseRateTable(rateTable);
	if (rates === null) return null;
	return { rules: CARRIER_PAY_RULES, rates, origin: 'table' };
}

function notionSchedule(pages: readonly unknown[]): PayrollSchedule | null {
	const rates: RateEntry[] | null = parsePayRatePages(pages);
	if (rates === null) return null;
	return { rules: CARRIER_PAY_RULES, rates, origin: 'notion' };
}

export async function loadPayroll(request: PayrollRequest = {}): Promise<PayrollPage> {
	const allowed = payrollAccessGranted({
		devMode: request.devMode ?? dev,
		accessKey: request.accessKey,
		authorization: request.authorization ?? null
	});
	if (!allowed) return { status: 'hidden' };

	const source = request.source?.trim().toLowerCase();
	const allowFixture = request.allowFixture ?? dev;
	if (source === 'unavailable') return { status: 'unavailable' };
	if (source === 'fixture') {
		if (!allowFixture) return { status: 'unavailable' };
		const projection = projectEarnings(
			fixturePayrollRecords(),
			PAYROLL_FIXTURE_TODAY,
			FIXTURE_PAY_SCHEDULE
		);
		return { status: 'ok', view: presentProjection(projection) };
	}

	const loaded = loadHistory(request);
	if (loaded.failed) return { status: 'unavailable' };
	const apiKey = request.apiKey?.trim();
	const databaseId = request.databaseId?.trim();
	const payRatesDatabaseId = request.payRatesDatabaseId?.trim();
	const today = request.today ?? localCalendarDay(new Date());
	if (!apiKey || !databaseId) {
		if (!loaded.history) return { status: 'unconfigured' };
		return {
			status: 'ok',
			view: presentProjection(
				projectEarnings([], today, historySchedule(loaded.history), loaded.history)
			)
		};
	}

	const controller = new AbortController();
	const fetcher: NotionFetcher = (url, init) => {
		controller.signal.throwIfAborted();
		return (request.fetcher ?? fetch)(url, {
			...init,
			signal: controller.signal,
			redirect: 'manual'
		});
	};
	try {
		const journalQuery = queryNotionDatabase(fetcher, apiKey, databaseId, {
			filterFor: () => ALL_ROWS,
			propertyNames: PAYROLL_PROPERTY_NAMES
		});
		const rateQuery = payRatesDatabaseId
			? queryNotionDatabase(fetcher, apiKey, payRatesDatabaseId, {
					filterFor: () => ALL_RATES,
					propertyNames: PAY_RATE_PROPERTY_NAMES
				})
			: Promise.resolve(null);
		const [pages, ratePages] = await within(Promise.all([journalQuery, rateQuery]), 8_000);
		const schedule =
			(ratePages ? notionSchedule(ratePages) : null) ??
			(loaded.history ? historySchedule(loaded.history) : null) ??
			tableSchedule(request.rateTable);
		if (!schedule) return { status: 'unavailable' };
		const parsed = parsePayrollPages(pages);
		const records = parsed.records;
		if (records.length === 0 && parsed.undated === 0 && !loaded.history) {
			return {
				status: 'empty',
				view: presentProjection(projectEarnings([], today, schedule, null))
			};
		}
		return {
			status: records.length === 0 && parsed.undated === 0 ? 'empty' : 'ok',
			view: presentProjection(projectEarnings(records, today, schedule, loaded.history))
		};
	} catch (error) {
		logFailure(error);
		if (!loaded.history) return { status: 'unavailable' };
		return {
			status: 'ok',
			view: presentProjection(
				projectEarnings([], today, historySchedule(loaded.history), loaded.history)
			)
		};
	} finally {
		controller.abort();
	}
}
