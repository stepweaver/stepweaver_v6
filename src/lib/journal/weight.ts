import { calendarDate } from '$lib/journal/mileage';

/**
 * Public weight change for the field journal.
 * The number is the latest valid weigh-in minus the earliest, after sorting by date.
 * Callers keep absolute weigh-ins on the server and send only relative changes.
 */

export type WeighInSample = {
	date: string;
	weight: unknown;
};

function usableWeight(value: unknown): number | null {
	if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
	return value;
}

function roundToTenth(value: number): number {
	const tenths = Math.round(Math.abs(value) * 10 + Number.EPSILON);
	const rounded = tenths / 10;
	const signed = value < 0 ? -rounded : rounded;
	return Object.is(signed, -0) ? 0 : signed;
}

/**
 * Change in pounds from the earliest dated weigh-in to the latest.
 * Blank, zero, negative, and invalid weights are skipped.
 * Returns null when fewer than two usable weigh-ins remain.
 */
function sortedWeighIns(samples: readonly WeighInSample[]) {
	const usable: { date: string; weight: number }[] = [];
	for (const sample of samples) {
		const date = calendarDate(sample.date);
		if (!date) continue;
		const weight = usableWeight(sample.weight);
		if (weight === null) continue;
		usable.push({ date, weight });
	}
	return usable.sort((a, b) => a.date.localeCompare(b.date));
}

export function publishedWeightChange(samples: readonly WeighInSample[]): number | null {
	const usable = sortedWeighIns(samples);
	if (usable.length < 2) return null;
	const earliest = usable[0]?.weight;
	const latest = usable.at(-1)?.weight;
	if (earliest === undefined || latest === undefined) return null;
	return roundToTenth(latest - earliest);
}

export type WeightTrendPoint = { month: string; changeLbs: number };

/** Baseline zero and the last valid weigh-in of each recorded month, relative to baseline. */
export function publishedWeightTrend(samples: readonly WeighInSample[]): WeightTrendPoint[] {
	const usable = sortedWeighIns(samples);
	const baseline = usable[0];
	if (!baseline || usable.length < 2) return [];
	const monthly = new Map<string, number>();
	for (const sample of usable.slice(1)) {
		monthly.set(sample.date.slice(0, 7), roundToTenth(sample.weight - baseline.weight));
	}
	return [
		{ month: baseline.date.slice(0, 7), changeLbs: 0 },
		...Array.from(monthly, ([month, changeLbs]) => ({ month, changeLbs }))
	];
}

/** One decimal place. Zero is "No change" rather than "0.0 lb". */
export function formatWeightChange(change: number): string {
	if (!Number.isFinite(change)) return 'No change';
	const rounded = roundToTenth(change);
	if (rounded === 0) return 'No change';
	const amount = Math.abs(rounded).toFixed(1);
	return rounded < 0 ? `${amount} lb lost` : `${amount} lb gained`;
}
