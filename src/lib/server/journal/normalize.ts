import {
	assessMileage,
	calendarDay,
	type MileageRecord,
	type MileageRejection
} from '$lib/journal/mileage';
import {
	publishedWeightChange,
	publishedWeightTrend,
	type WeightTrendPoint
} from '$lib/journal/weight';

/** Public Field Journal fields. Every other Notion property stays unread. */
export const JOURNAL_PROPERTY_NAMES = [
	'Date',
	'Miles Walked',
	'Publish Public',
	'Weight Lbs'
] as const;

export class JournalShapeError extends Error {
	constructor() {
		super('Journal response was incomplete');
		this.name = 'JournalShapeError';
	}
}

export type JournalSnapshot =
	| {
			kind: 'records';
			records: MileageRecord[];
			weightChangeLbs: number | null;
			weightTrend: WeightTrendPoint[];
	  }
	| { kind: 'rejected'; rejections: MileageRejection[] };

function isPublic(property: unknown): boolean {
	if (!property || typeof property !== 'object') return false;
	return (property as { checkbox?: unknown }).checkbox === true;
}

function dateValue(property: unknown): unknown {
	if (!property || typeof property !== 'object') return property ?? null;
	const date = (property as { date?: unknown }).date;
	if (!date || typeof date !== 'object') return null;
	const start = (date as { start?: unknown }).start;
	return typeof start === 'string' ? start : null;
}

function numberValue(property: unknown): unknown {
	if (property === undefined || property === null) return null;
	if (typeof property !== 'object') return property;
	const number = (property as { number?: unknown }).number;
	return number === undefined ? null : number;
}

/**
 * Include recorded measurements automatically, regardless of the legacy checkbox.
 * Legacy marked rows with no measurements preserve the historical date range.
 * A public row with a bad date or mileage rejects the snapshot instead of shrinking the total.
 * Weight is read only long enough to derive relative changes. The snapshot never keeps absolute weights.
 */
export function projectPublicPages(pages: readonly unknown[]): JournalSnapshot {
	const rows: { date: unknown; miles: unknown }[] = [];
	const weights = new Map<string, unknown>();
	for (const page of pages) {
		if (!page || typeof page !== 'object') throw new JournalShapeError();
		const properties = (page as { properties?: unknown }).properties;
		if (!properties || typeof properties !== 'object') throw new JournalShapeError();
		const record = properties as Record<string, unknown>;
		const miles = numberValue(record['Miles Walked']);
		const weight = numberValue(record['Weight Lbs']);
		if (miles === null && weight === null && !isPublic(record['Publish Public'])) continue;
		const date = dateValue(record.Date);
		rows.push({ date, miles });
		const day = calendarDay(date);
		if (day) weights.set(day, weight);
	}
	const assessed = assessMileage(rows);
	if (!assessed.ok) return { kind: 'rejected', rejections: assessed.rejections };
	const samples = assessed.records.map((record) => ({
		date: record.date,
		weight: weights.get(record.date) ?? null
	}));
	return {
		kind: 'records',
		records: assessed.records,
		weightChangeLbs: publishedWeightChange(samples),
		weightTrend: publishedWeightTrend(samples)
	};
}
