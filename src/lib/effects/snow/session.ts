import type { SnowAction, SnowMode, SnowSessionSnapshot, SnowWeather } from './types';

type Listener = (_snapshot: SnowSessionSnapshot) => void;

let mode: SnowMode = 'auto';
let resumeMode: SnowMode = 'auto';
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
	resumeMode = 'auto';
	clearGeneration = 0;
	weather = null;
	emit();
}

export function applySnowAction(action: SnowAction) {
	if (action === 'clear') clearGeneration += 1;
	else {
		mode = action;
		if (action !== 'off') resumeMode = action;
	}
	emit();
}

/** Stops new flakes and leaves settled snow where it is. */
export function pauseSnow() {
	if (mode !== 'off') resumeMode = mode;
	mode = 'off';
	emit();
}

/** Stops new flakes and removes settled snow. Resume restores the previous mode. */
export function hideSnow() {
	if (mode !== 'off') resumeMode = mode;
	mode = 'off';
	clearGeneration += 1;
	emit();
}

export function resumeSnow() {
	mode = resumeMode === 'off' ? 'auto' : resumeMode;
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
