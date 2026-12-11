import type { SnowWeather } from '$lib/effects/snow/types';
import { ENVIRONMENT_REFRESH_MS } from './environment';

/**
 * Three missed refreshes. One failure keeps the reading. Continuous failure
 * stops driving the scene so an old storm cannot linger all afternoon.
 */
export const OBSERVATION_MAX_AGE_MS = ENVIRONMENT_REFRESH_MS * 3;

export type Observation = SnowWeather & { observedAt: number };

type Listener = () => void;

const listeners = new Set<Listener>();
let observation: Observation | null = null;

export function readObservation(): Observation | null {
	return observation ? { ...observation } : null;
}

export function observationIsFresh(now: number, maxAge = OBSERVATION_MAX_AGE_MS): boolean {
	if (!observation) return false;
	if (!Number.isFinite(now) || !Number.isFinite(observation.observedAt)) return false;
	const age = now - observation.observedAt;
	return age >= 0 && age <= maxAge;
}

export function observationAge(now: number): number | null {
	if (!observation || !Number.isFinite(now) || !Number.isFinite(observation.observedAt))
		return null;
	return now - observation.observedAt;
}

/** Weather fields without the timestamp. Null once the reading is past the bound. */
export function readFreshWeather(now: number): SnowWeather | null {
	if (!observationIsFresh(now) || !observation) return null;
	return weatherOf(observation);
}

export function rememberObservation(next: SnowWeather | null, observedAt = Date.now()) {
	if (!next) {
		observation = null;
	} else {
		observation = {
			...weatherOf(next),
			observedAt: Number.isFinite(observedAt) ? observedAt : Date.now()
		};
	}
	emit();
}

export function resetObservation() {
	observation = null;
	emit();
}

export function subscribeObservation(listener: Listener): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

function weatherOf(source: SnowWeather): SnowWeather {
	return {
		condition: typeof source.condition === 'string' ? source.condition : '',
		tempF: finiteOrNull(source.tempF),
		windMph: finiteOrNull(source.windMph),
		windDeg: finiteOrNull(source.windDeg),
		humidity: finiteOrNull(source.humidity)
	};
}

function finiteOrNull(value: number | null | undefined): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function emit() {
	for (const listener of listeners) listener();
}
