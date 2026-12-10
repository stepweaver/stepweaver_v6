import {
	emptyCarrierCycleState,
	parseCarrierCycleState,
	serializeCarrierCycleState,
	type CarrierCycleState
} from '$lib/carrier/state';

export const CARRIER_CYCLE_OBJECT = 'carrier-cycle-private';

export type CycleRecord = { revision: number; payload: string };

export type CycleSwap =
	| { ok: true; revision: number; record: CycleRecord }
	| { ok: false; reason: 'conflict' | 'corrupt' | 'invalid'; record: CycleRecord | null };

export type CycleMutation =
	| { ok: true; state: CarrierCycleState }
	| { ok: false; error: string; kind: 'validation' | 'storage' };

const CORRUPT =
	'Carrier schedule state is unreadable. Existing data was not changed. Reload and try again.';
const CONFLICT = 'Carrier schedule changed while saving. Reload and try again.';

export function compareAndSwapCarrierCycle(
	current: CycleRecord | null,
	baseRevision: number,
	nextPayload: string
): CycleSwap {
	if (current && !parseCarrierCycleState(current.payload)) {
		return { ok: false, reason: 'corrupt', record: current };
	}
	if (!parseCarrierCycleState(nextPayload)) {
		return { ok: false, reason: 'invalid', record: current };
	}
	const revision = current?.revision ?? 0;
	if (revision !== baseRevision) return { ok: false, reason: 'conflict', record: current };
	const record = { revision: revision + 1, payload: nextPayload };
	return { ok: true, revision: record.revision, record };
}

/** Writes the legacy payload only when the authoritative store is still empty. */
export function importLegacyCarrierCycle(current: CycleRecord | null, payload: string): CycleSwap {
	if (current) return { ok: false, reason: 'conflict', record: current };
	return compareAndSwapCarrierCycle(null, 0, payload);
}

export function isCycleError(
	value: CarrierCycleState | { error: string }
): value is { error: string } {
	return 'error' in value && typeof value.error === 'string' && !('version' in value);
}

/**
 * In-process stand-in for the Durable Object transaction. Calls run one at a
 * time, and a failed or corrupt read does not write. Production uses
 * `CarrierCycleStore` for the same rule across isolates.
 */
export function createSerialCarrierAuthority(initial: CycleRecord | null = null) {
	let record = initial;
	let chain: Promise<unknown> = Promise.resolve();

	function enqueue<T>(work: () => T): Promise<T> {
		const run = chain.then(work, work);
		chain = run.then(
			() => undefined,
			() => undefined
		);
		return run;
	}

	return {
		read(): Promise<
			| { status: 'ok'; revision: number; state: CarrierCycleState }
			| { status: 'missing'; state: CarrierCycleState }
			| { status: 'corrupt' }
		> {
			return enqueue(() => {
				if (!record) return { status: 'missing' as const, state: emptyCarrierCycleState() };
				const state = parseCarrierCycleState(record.payload);
				if (!state) return { status: 'corrupt' as const };
				return { status: 'ok' as const, revision: record.revision, state };
			});
		},
		mutate(
			change: (state: CarrierCycleState) => CarrierCycleState | { error: string }
		): Promise<CycleMutation> {
			return enqueue(() => {
				const result = applyRecordChange(record, change);
				if (result.record !== undefined) record = result.record;
				return result.mutation;
			});
		}
	};
}

function applyRecordChange(
	record: CycleRecord | null,
	change: (state: CarrierCycleState) => CarrierCycleState | { error: string }
): { record?: CycleRecord | null; mutation: CycleMutation } {
	if (record && !parseCarrierCycleState(record.payload)) {
		return { mutation: { ok: false, error: CORRUPT, kind: 'storage' } };
	}
	const state = record ? parseCarrierCycleState(record.payload) : emptyCarrierCycleState();
	if (!state) return { mutation: { ok: false, error: CORRUPT, kind: 'storage' } };
	const next = change(state);
	if (isCycleError(next)) return { mutation: { ok: false, error: next.error, kind: 'validation' } };
	const swapped = compareAndSwapCarrierCycle(
		record,
		record?.revision ?? 0,
		serializeCarrierCycleState(next)
	);
	if (!swapped.ok) {
		const error = swapped.reason === 'corrupt' ? CORRUPT : CONFLICT;
		return { record: swapped.record, mutation: { ok: false, error, kind: 'storage' } };
	}
	return { record: swapped.record, mutation: { ok: true, state: next } };
}

export { CORRUPT as CARRIER_CYCLE_CORRUPT_MESSAGE, CONFLICT as CARRIER_CYCLE_CONFLICT_MESSAGE };
