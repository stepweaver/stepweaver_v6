import { readFileSync, writeFileSync, mkdirSync, renameSync, unlinkSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { dev } from '$app/environment';
import {
	emptyCarrierCycleState,
	fixtureCarrierCycleState,
	parseCarrierCycleState,
	serializeCarrierCycleState,
	type CarrierCycleState
} from '$lib/carrier/state';
import {
	CARRIER_CYCLE_CONFLICT_MESSAGE,
	CARRIER_CYCLE_CORRUPT_MESSAGE,
	isCycleError,
	type CycleMutation
} from './authority';

/** Private KV key. Not earnings history and not a public cache. */
export const CARRIER_CYCLE_KV_KEY = 'carrier-cycle-private-v1';

export type CarrierCycleStore = {
	get(key: string): Promise<string | null>;
	put(key: string, value: string): Promise<void>;
};

export type CarrierCycleDurableClient = {
	read(): Promise<
		| { status: 'ok'; revision: number; payload: string }
		| { status: 'missing' }
		| { status: 'corrupt' }
		| { status: 'unavailable' }
	>;
	commit(
		baseRevision: number,
		payload: string
	): Promise<
		| { ok: true; revision: number }
		| { ok: false; reason: 'conflict' | 'corrupt' | 'invalid' | 'unavailable' }
	>;
};

export type CarrierCycleRequest = {
	source?: string;
	store?: CarrierCycleStore;
	stateFile?: string;
	devMode?: boolean;
	allowFixture?: boolean;
	authorized?: boolean;
	/**
	 * `legacy` keeps the KV or local file writer. `durable-object` refuses to
	 * write unless `durable` is set, so KV and the object are never both authors.
	 */
	authorityMode?: 'legacy' | 'durable-object';
	durable?: CarrierCycleDurableClient;
};

/**
 * Distinguishes bootstrap, corrupt data, and storage failure.
 * Mutation paths must not write after corrupt or unavailable.
 * Missing may bootstrap from empty. Display paths may still soften failures.
 */
export type CarrierCycleReadResult =
	| { status: 'ok'; state: CarrierCycleState }
	| { status: 'missing'; state: CarrierCycleState }
	| { status: 'corrupt'; error: string }
	| { status: 'unavailable'; error: string }
	| { status: 'unauthorized'; state: CarrierCycleState };

const CORRUPT_MESSAGE =
	'Carrier schedule state is unreadable. Existing data was not changed. Reload and try again.';
const UNAVAILABLE_MESSAGE =
	'Carrier schedule storage is unavailable. Existing data was not changed. Try again shortly.';

function atomicWriteFile(path: string, payload: string): void {
	mkdirSync(dirname(path), { recursive: true });
	const temp = `${path}.${process.pid}.${randomUUID()}.tmp`;
	try {
		writeFileSync(temp, payload, 'utf8');
		try {
			renameSync(temp, path);
		} catch {
			// Windows cannot always rename over an existing file.
			unlinkSync(path);
			renameSync(temp, path);
		}
	} catch (error) {
		try {
			unlinkSync(temp);
		} catch {
			/* Best-effort cleanup of a partial temp file. */
		}
		throw error;
	}
}

/**
 * Strict read for mutation paths. Does not invent empty state after a failed parse
 * or thrown storage error.
 */
export async function readCarrierCycleState(
	request: CarrierCycleRequest = {}
): Promise<CarrierCycleReadResult> {
	if (request.authorized !== true) {
		return { status: 'unauthorized', state: emptyCarrierCycleState() };
	}
	const source = request.source?.trim().toLowerCase();
	const allowFixture = request.allowFixture ?? dev;
	if (source === 'fixture') {
		return allowFixture
			? { status: 'ok', state: fixtureCarrierCycleState() }
			: { status: 'missing', state: emptyCarrierCycleState() };
	}
	const devMode = request.devMode ?? dev;
	const file = request.stateFile?.trim();
	if (devMode && file) {
		const path = resolve(file);
		try {
			const raw = readFileSync(path, 'utf8');
			const parsed = parseCarrierCycleState(raw);
			if (!parsed) return { status: 'corrupt', error: CORRUPT_MESSAGE };
			return { status: 'ok', state: parsed };
		} catch (error) {
			const code =
				error && typeof error === 'object' && 'code' in error
					? String((error as { code?: unknown }).code)
					: '';
			if (code === 'ENOENT') return { status: 'missing', state: emptyCarrierCycleState() };
			return { status: 'unavailable', error: UNAVAILABLE_MESSAGE };
		}
	}
	if (request.store) {
		try {
			const stored = await request.store.get(CARRIER_CYCLE_KV_KEY);
			if (stored === null) return { status: 'missing', state: emptyCarrierCycleState() };
			const parsed = parseCarrierCycleState(stored);
			if (!parsed) return { status: 'corrupt', error: CORRUPT_MESSAGE };
			return { status: 'ok', state: parsed };
		} catch {
			return { status: 'unavailable', error: UNAVAILABLE_MESSAGE };
		}
	}
	return { status: 'missing', state: emptyCarrierCycleState() };
}

/**
 * Soft read for display. Missing, corrupt, and unavailable all surface as empty
 * so the page still renders. Mutations must use `readCarrierCycleState` instead.
 */
export async function loadCarrierCycleState(
	request: CarrierCycleRequest = {}
): Promise<CarrierCycleState> {
	const result = await readCarrierCycleState(request);
	if (result.status === 'ok' || result.status === 'missing' || result.status === 'unauthorized') {
		return result.state;
	}
	return emptyCarrierCycleState();
}

/**
 * Loads state for a mutation. Corrupt or unavailable reads fail closed with zero writes.
 * Missing bootstraps from empty once.
 */
export async function loadCarrierCycleStateForMutation(
	request: CarrierCycleRequest
): Promise<{ ok: true; state: CarrierCycleState } | { ok: false; error: string }> {
	const result = await readCarrierCycleState(request);
	if (result.status === 'ok' || result.status === 'missing') {
		return { ok: true, state: result.state };
	}
	if (result.status === 'unauthorized') {
		return { ok: false, error: 'Not authorized.' };
	}
	return { ok: false, error: result.error };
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
			atomicWriteFile(resolve(file), payload);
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

/**
 * One mutation boundary. Legacy mode is still read-modify-write on KV or the
 * dev file. Durable-object mode retries a compare-and-swap so two overlapping
 * updates both land. Corrupt reads fail closed in either mode.
 */
export async function mutateCarrierCycleState(
	request: CarrierCycleRequest,
	change: (state: CarrierCycleState) => CarrierCycleState | { error: string }
): Promise<CycleMutation> {
	if (request.authorized !== true) return { ok: false, error: 'Not authorized.', kind: 'storage' };
	if (request.authorityMode === 'durable-object') return mutateDurable(request, change);
	const loaded = await loadCarrierCycleStateForMutation(request);
	if (!loaded.ok) return { ok: false, error: loaded.error, kind: 'storage' };
	const next = change(loaded.state);
	if (isCycleError(next)) return { ok: false, error: next.error, kind: 'validation' };
	const saved = await saveCarrierCycleState(request, next);
	if (!saved.ok) return { ok: false, error: saved.error, kind: 'storage' };
	return { ok: true, state: next };
}

async function mutateDurable(
	request: CarrierCycleRequest,
	change: (state: CarrierCycleState) => CarrierCycleState | { error: string }
): Promise<CycleMutation> {
	const durable = request.durable;
	if (!durable) {
		return { ok: false, error: UNAVAILABLE_MESSAGE, kind: 'storage' };
	}
	for (let attempt = 0; attempt < 4; attempt++) {
		let current: Awaited<ReturnType<CarrierCycleDurableClient['read']>>;
		try {
			current = await durable.read();
		} catch {
			return { ok: false, error: UNAVAILABLE_MESSAGE, kind: 'storage' };
		}
		if (current.status === 'corrupt' || current.status === 'unavailable') {
			return {
				ok: false,
				error: current.status === 'corrupt' ? CORRUPT_MESSAGE : UNAVAILABLE_MESSAGE,
				kind: 'storage'
			};
		}
		const state =
			current.status === 'ok' ? parseCarrierCycleState(current.payload) : emptyCarrierCycleState();
		if (!state) return { ok: false, error: CORRUPT_MESSAGE, kind: 'storage' };
		const next = change(state);
		if (isCycleError(next)) return { ok: false, error: next.error, kind: 'validation' };
		let saved: Awaited<ReturnType<CarrierCycleDurableClient['commit']>>;
		try {
			saved = await durable.commit(
				current.status === 'ok' ? current.revision : 0,
				serializeCarrierCycleState(next)
			);
		} catch {
			return { ok: false, error: UNAVAILABLE_MESSAGE, kind: 'storage' };
		}
		if (saved.ok) return { ok: true, state: next };
		if (saved.reason === 'conflict') continue;
		if (saved.reason === 'corrupt')
			return { ok: false, error: CARRIER_CYCLE_CORRUPT_MESSAGE, kind: 'storage' };
		return { ok: false, error: CARRIER_CYCLE_CONFLICT_MESSAGE, kind: 'storage' };
	}
	return { ok: false, error: CARRIER_CYCLE_CONFLICT_MESSAGE, kind: 'storage' };
}
