import { resetEnvironmentPreference, writeEnvironmentPreference } from '$lib/effects/environment';
import type { SnowAction, SnowMode, SnowSessionSnapshot, SnowWeather } from './types';

type Listener = (_snapshot: SnowSessionSnapshot) => void;

let mode: SnowMode = 'auto';
let clearGeneration = 0;
let weather: SnowWeather | null = null;
const listeners = new Set<Listener>();

export function readSnowSession(): SnowSessionSnapshot {
	return {
		mode,
		clearGeneration,
		weather: weather ? { ...weather } : null
	};
}

export function subscribeSnowSession(listener: Listener): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function resetSnowSession() {
	mode = 'auto';
	clearGeneration = 0;
	weather = null;
	resetEnvironmentPreference();
	emit();
}

export function applySnowAction(action: SnowAction) {
	if (action === 'clear') clearGeneration += 1;
	else {
		mode = action;
		writeEnvironmentPreference(action === 'off' ? 'off' : 'on');
	}
	emit();
}

/** The header and menu control. Off removes the overlay and stops weather polling. */
export function setEnvironmentalEffects(enabled: boolean) {
	if (enabled) {
		if (mode === 'off') mode = 'auto';
	} else {
		clearGeneration += 1;
		mode = 'off';
	}
	writeEnvironmentPreference(enabled ? 'on' : 'off');
	emit();
}

/** Keeps the last successful reading. A failed lookup should not call this. */
export function rememberSnowWeather(next: SnowWeather | null) {
	weather = next ? { ...next } : null;
	emit();
}

function emit() {
	const snapshot = readSnowSession();
	for (const listener of listeners) listener(snapshot);
}
