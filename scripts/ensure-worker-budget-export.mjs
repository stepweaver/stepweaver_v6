import { existsSync, readFileSync, writeFileSync } from 'node:fs';

/**
 * adapter-cloudflare writes `.svelte-kit/cloudflare/_worker.js` with only a
 * default export. Durable Objects have to be exported from that same entry.
 * Append the class after the adapter finishes so Wrangler still bundles it.
 */
export const WORKER_ENTRY = '.svelte-kit/cloudflare/_worker.js';
export const BUDGET_EXPORT =
	"export { LambdaDailyBudget } from '../../src/lib/server/lambda/daily-budget.ts';";
export const CARRIER_EXPORT =
	"export { CarrierCycleStore } from '../../src/lib/server/carrier/cycle-store.ts';";

export function ensureWorkerBudgetExport() {
	if (!existsSync(WORKER_ENTRY)) return false;
	const source = readFileSync(WORKER_ENTRY, 'utf8');
	let next = source.endsWith('\n') || source.length === 0 ? source : `${source}\n`;
	if (!next.includes(BUDGET_EXPORT)) next = `${next}${BUDGET_EXPORT}\n`;
	if (!next.includes(CARRIER_EXPORT)) next = `${next}${CARRIER_EXPORT}\n`;
	if (next !== source) writeFileSync(WORKER_ENTRY, next);
	return true;
}
