import { DurableObject } from 'cloudflare:workers';
import { parseCarrierCycleState } from '$lib/carrier/state';
import {
	compareAndSwapCarrierCycle,
	importLegacyCarrierCycle,
	type CycleRecord
} from './authority';

/**
 * One object is the only CarrierCycle writer after the authority flag is on.
 * KV is not updated here. A corrupt stored payload fails the transaction
 * without a write.
 */
export class CarrierCycleStore extends DurableObject<Env> {
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		ctx.blockConcurrencyWhile(async () => {
			this.ctx.storage.sql.exec(
				`CREATE TABLE IF NOT EXISTS cycle (
					id INTEGER PRIMARY KEY CHECK (id = 1),
					revision INTEGER NOT NULL,
					payload TEXT NOT NULL
				)`
			);
		});
	}

	read():
		| { status: 'ok'; revision: number; payload: string }
		| { status: 'missing' }
		| { status: 'corrupt' } {
		return this.ctx.storage.transactionSync(() => {
			const row = this.row();
			if (!row) return { status: 'missing' as const };
			if (!parseCarrierCycleState(row.payload)) return { status: 'corrupt' as const };
			return { status: 'ok' as const, revision: row.revision, payload: row.payload };
		});
	}

	commit(
		baseRevision: number,
		payload: string
	): { ok: true; revision: number } | { ok: false; reason: 'conflict' | 'corrupt' | 'invalid' } {
		return this.ctx.storage.transactionSync(() => {
			const swapped = compareAndSwapCarrierCycle(this.row(), baseRevision, payload);
			if (!swapped.ok) return { ok: false as const, reason: swapped.reason };
			this.write(swapped.record);
			return { ok: true as const, revision: swapped.revision };
		});
	}

	importLegacy(
		payload: string
	): { ok: true; revision: number } | { ok: false; reason: 'conflict' | 'corrupt' | 'invalid' } {
		return this.ctx.storage.transactionSync(() => {
			const swapped = importLegacyCarrierCycle(this.row(), payload);
			if (!swapped.ok) return { ok: false as const, reason: swapped.reason };
			this.write(swapped.record);
			return { ok: true as const, revision: swapped.revision };
		});
	}

	private row(): CycleRecord | null {
		const row = this.ctx.storage.sql
			.exec<{ revision: number; payload: string }>(
				'SELECT revision, payload FROM cycle WHERE id = 1'
			)
			.toArray()[0];
		if (
			!row ||
			!Number.isInteger(row.revision) ||
			row.revision < 1 ||
			typeof row.payload !== 'string'
		) {
			return null;
		}
		return { revision: row.revision, payload: row.payload };
	}

	private write(record: CycleRecord) {
		this.ctx.storage.sql.exec(
			`INSERT INTO cycle (id, revision, payload) VALUES (1, ?, ?)
			 ON CONFLICT(id) DO UPDATE SET revision = excluded.revision, payload = excluded.payload`,
			record.revision,
			record.payload
		);
	}
}
