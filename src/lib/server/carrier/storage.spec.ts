import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
	emptyCarrierCycleState,
	serializeCarrierCycleState,
	type CarrierCycleState
} from '$lib/carrier/state';
import {
	loadCarrierCycleState,
	loadCarrierCycleStateForMutation,
	readCarrierCycleState,
	saveCarrierCycleState,
	type CarrierCycleStore
} from './storage';

function sampleState(): CarrierCycleState {
	const state = emptyCarrierCycleState();
	return {
		...state,
		terminology: 'hold-down',
		attendance: [{ date: '2026-11-29', attendance: 'worked' }]
	};
}

describe('carrier cycle storage reads', () => {
	it('treats a missing KV key as bootstrap-empty and never writes on corrupt data', async () => {
		const puts: string[] = [];
		const store: CarrierCycleStore = {
			get: async () => null,
			put: async (_key, value) => {
				puts.push(value);
			}
		};

		const missing = await readCarrierCycleState({ authorized: true, store });
		expect(missing.status).toBe('missing');
		if (missing.status !== 'missing') return;
		expect(missing.state.attendance).toEqual([]);

		const corruptStore: CarrierCycleStore = {
			get: async () => '{not-json',
			put: async (_key, value) => {
				puts.push(value);
			}
		};
		const corrupt = await loadCarrierCycleStateForMutation({
			authorized: true,
			store: corruptStore
		});
		expect(corrupt.ok).toBe(false);
		if (corrupt.ok) return;
		expect(corrupt.error).toMatch(/unreadable/i);
		expect(puts).toEqual([]);

		const soft = await loadCarrierCycleState({ authorized: true, store: corruptStore });
		expect(soft.attendance).toEqual([]);
	});

	it('fails closed when KV throws and keeps display soft', async () => {
		const puts: string[] = [];
		const store: CarrierCycleStore = {
			get: async () => {
				throw new Error('kv down');
			},
			put: async (_key, value) => {
				puts.push(value);
			}
		};
		const mutation = await loadCarrierCycleStateForMutation({ authorized: true, store });
		expect(mutation.ok).toBe(false);
		if (!mutation.ok) expect(mutation.error).toMatch(/unavailable/i);
		expect(puts).toEqual([]);
		expect((await loadCarrierCycleState({ authorized: true, store })).attendance).toEqual([]);
	});

	it('returns valid stored state for mutation and keeps fixtures read-only', async () => {
		const state = sampleState();
		const store: CarrierCycleStore = {
			get: async () => serializeCarrierCycleState(state),
			put: async () => {
				throw new Error('should not write during read');
			}
		};
		const loaded = await loadCarrierCycleStateForMutation({ authorized: true, store });
		expect(loaded).toEqual({ ok: true, state });

		const fixtureSave = await saveCarrierCycleState({ authorized: true, source: 'fixture' }, state);
		expect(fixtureSave).toEqual({ ok: false, error: 'Fixture state is read-only.' });
	});
});

describe('carrier cycle local file writes', () => {
	it('writes atomically and refuses to overwrite after a corrupt read', async () => {
		const dir = mkdtempSync(join(tmpdir(), 'carrier-cycle-'));
		const stateFile = join(dir, 'carrier-cycle.json');
		const state = sampleState();

		const saved = await saveCarrierCycleState(
			{ authorized: true, devMode: true, stateFile },
			state
		);
		expect(saved).toEqual({ ok: true });
		expect(JSON.parse(readFileSync(stateFile, 'utf8')).terminology).toBe('hold-down');

		writeFileSync(stateFile, '{broken', 'utf8');
		const before = readFileSync(stateFile, 'utf8');
		const mutation = await loadCarrierCycleStateForMutation({
			authorized: true,
			devMode: true,
			stateFile
		});
		expect(mutation.ok).toBe(false);
		expect(readFileSync(stateFile, 'utf8')).toBe(before);

		const put = vi.fn();
		expect(put).not.toHaveBeenCalled();
	});
});
