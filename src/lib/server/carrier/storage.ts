import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { dev } from '$app/environment';
import {
	emptyCarrierCycleState,
	fixtureCarrierCycleState,
	parseCarrierCycleState,
	serializeCarrierCycleState,
	type CarrierCycleState
} from '$lib/carrier/state';

/** Private KV key. Not earnings history and not a public cache. */
export const CARRIER_CYCLE_KV_KEY = 'carrier-cycle-private-v1';

export type CarrierCycleStore = {
	get(key: string): Promise<string | null>;
	put(key: string, value: string): Promise<void>;
};

export type CarrierCycleRequest = {
	source?: string;
	store?: CarrierCycleStore;
	stateFile?: string;
	devMode?: boolean;
	allowFixture?: boolean;
	authorized?: boolean;
};

export async function loadCarrierCycleState(
	request: CarrierCycleRequest = {}
): Promise<CarrierCycleState> {
	if (request.authorized !== true) return emptyCarrierCycleState();
	const source = request.source?.trim().toLowerCase();
	const allowFixture = request.allowFixture ?? dev;
	if (source === 'fixture') {
		return allowFixture ? fixtureCarrierCycleState() : emptyCarrierCycleState();
	}
	const devMode = request.devMode ?? dev;
	const file = request.stateFile?.trim();
	if (devMode && file) {
		try {
			const parsed = parseCarrierCycleState(readFileSync(resolve(file), 'utf8'));
			return parsed ?? emptyCarrierCycleState();
		} catch {
			return emptyCarrierCycleState();
		}
	}
	if (request.store) {
		try {
			const stored = await request.store.get(CARRIER_CYCLE_KV_KEY);
			if (stored === null) return emptyCarrierCycleState();
			return parseCarrierCycleState(stored) ?? emptyCarrierCycleState();
		} catch {
			return emptyCarrierCycleState();
		}
	}
	return emptyCarrierCycleState();
}

export async function saveCarrierCycleState(
	request: CarrierCycleRequest,
	state: CarrierCycleState
): Promise<{ ok: true } | { ok: false; error: string }> {
	if (request.authorized !== true) {
		return { ok: false, error: 'Not authorized.' };
	}
	const source = request.source?.trim().toLowerCase();
	if (source === 'fixture') {
		return { ok: false, error: 'Fixture state is read-only.' };
	}
	const payload = serializeCarrierCycleState(state);
	const devMode = request.devMode ?? dev;
	const file = request.stateFile?.trim();
	if (devMode && file) {
		try {
			const path = resolve(file);
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, payload, 'utf8');
			return { ok: true };
		} catch {
			return { ok: false, error: 'Could not write local carrier state.' };
		}
	}
	if (request.store) {
		try {
			await request.store.put(CARRIER_CYCLE_KV_KEY, payload);
			return { ok: true };
		} catch {
			return { ok: false, error: 'Could not save carrier state.' };
		}
	}
	return { ok: false, error: 'Carrier state storage is not configured.' };
}
