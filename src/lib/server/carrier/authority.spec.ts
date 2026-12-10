import { describe, expect, it } from 'vitest';
import {
	emptyCarrierCycleState,
	parseCarrierCycleState,
	serializeCarrierCycleState
} from '$lib/carrier/state';
import { mutateCarrierCycleState } from './storage';
import {
	compareAndSwapCarrierCycle,
	createSerialCarrierAuthority,
	importLegacyCarrierCycle
} from './authority';

describe('carrier cycle authority', () => {
	it('keeps both overlapping additions instead of letting the second write win', async () => {
		const authority = createSerialCarrierAuthority(null);
		const [first, second] = await Promise.all([
			authority.mutate((state) => ({
				...state,
				verifiedPaydays: [...state.verifiedPaydays, '2026-01-02']
			})),
			authority.mutate((state) => ({
				...state,
				verifiedPaydays: [...state.verifiedPaydays, '2026-01-09']
			}))
		]);
		expect(first.ok).toBe(true);
		expect(second.ok).toBe(true);
		const stored = await authority.read();
		expect(stored.status).toBe('ok');
		if (stored.status !== 'ok') return;
		expect([...stored.state.verifiedPaydays].sort()).toEqual(['2026-01-02', '2026-01-09']);
	});

	it('fails closed on a corrupt record and refuses a second legacy import', async () => {
		const corrupt = createSerialCarrierAuthority({ revision: 1, payload: '{broken' });
		const denied = await corrupt.mutate((state) => state);
		expect(denied.ok).toBe(false);
		if (denied.ok) return;
		expect(denied.kind).toBe('storage');
		const still = await corrupt.read();
		expect(still.status).toBe('corrupt');

		const imported = importLegacyCarrierCycle(
			null,
			serializeCarrierCycleState(emptyCarrierCycleState())
		);
		expect(imported.ok).toBe(true);
		if (!imported.ok) return;
		const again = importLegacyCarrierCycle(imported.record, imported.record.payload);
		expect(again.ok).toBe(false);
		if (again.ok) return;
		expect(again.record).toEqual(imported.record);
		expect(compareAndSwapCarrierCycle(imported.record, 0, imported.record.payload).ok).toBe(false);
	});

	it('retries a durable compare-and-swap so simultaneous updates both survive', async () => {
		const box: { record: { revision: number; payload: string } | null } = { record: null };
		let commits = 0;
		const durable = {
			async read() {
				await Promise.resolve();
				const current = box.record;
				if (!current) return { status: 'missing' as const };
				if (!parseCarrierCycleState(current.payload)) return { status: 'corrupt' as const };
				return { status: 'ok' as const, revision: current.revision, payload: current.payload };
			},
			async commit(baseRevision: number, payload: string) {
				await Promise.resolve();
				commits += 1;
				const swapped = compareAndSwapCarrierCycle(box.record, baseRevision, payload);
				if (!swapped.ok) return { ok: false as const, reason: swapped.reason };
				box.record = swapped.record;
				return { ok: true as const, revision: swapped.revision };
			}
		};
		const results = await Promise.all([
			mutateCarrierCycleState(
				{ authorized: true, authorityMode: 'durable-object', durable },
				(state) => ({ ...state, verifiedPaydays: [...state.verifiedPaydays, 'a'] })
			),
			mutateCarrierCycleState(
				{ authorized: true, authorityMode: 'durable-object', durable },
				(state) => ({ ...state, verifiedPaydays: [...state.verifiedPaydays, 'b'] })
			)
		]);
		expect(results.every((result) => result.ok)).toBe(true);
		expect(commits).toBeGreaterThan(2);
		const parsed = box.record ? parseCarrierCycleState(box.record.payload) : null;
		expect(parsed?.verifiedPaydays.sort()).toEqual(['a', 'b']);

		box.record = { revision: 4, payload: '{broken' };
		const blocked = await mutateCarrierCycleState(
			{ authorized: true, authorityMode: 'durable-object', durable },
			(state) => ({ ...state, verifiedPaydays: ['should-not-write'] })
		);
		expect(blocked).toMatchObject({ ok: false, kind: 'storage' });
		expect(box.record?.payload).toBe('{broken');
	});
});
