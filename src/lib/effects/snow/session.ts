import { resetEnvironmentPreference, writeEnvironmentPreference } from '$lib/effects/environment';
import {
	readManual,
	resetManual,
	setGlassEnabled,
	setManualAtmosphere,
	type ManualAtmosphere
} from '$lib/effects/manual';
import { readObservation, rememberObservation, resetObservation } from '$lib/effects/observation';
import type { SnowAction, SnowMode, SnowSessionSnapshot, SnowWeather } from './types';

type Listener = (_snapshot: SnowSessionSnapshot) => void;

let mode: SnowMode = 'auto';
let clearGeneration = 0;
const listeners = new Set<Listener>();

export function readSnowSession(): SnowSessionSnapshot {
	const stored = readObservation();
	return {
		mode,
		clearGeneration,
		weather: stored
			? {
					condition: stored.condition,
					tempF: stored.tempF,
					windMph: stored.windMph,
					windDeg: stored.windDeg,
					humidity: stored.humidity ?? null
				}
			: null
	};
}

export function subscribeSnowSession(listener: Listener): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function resetSnowSession() {
	mode = 'auto';
	clearGeneration = 0;
	resetObservation();
	resetManual();
	resetEnvironmentPreference();
	emit();
}

export function applySnowAction(action: SnowAction) {
	if (action === 'clear') clearGeneration += 1;
	else {
		mode = action;
		writeEnvironmentPreference(action === 'off' ? 'off' : 'on');
		if (action === 'off') {
			setManualAtmosphere({ kind: 'off' });
			setGlassEnabled(false);
		} else if (action === 'auto') {
			setManualAtmosphere({ kind: 'auto' });
		} else {
			setManualAtmosphere({ kind: 'snow', intensity: action });
		}
	}
	emit();
}

/** The header and menu control. Off removes the overlay and stops weather polling. */
export function setEnvironmentalEffects(enabled: boolean) {
	if (enabled) {
		if (mode === 'off') mode = 'auto';
		setManualAtmosphere({ kind: 'auto' });
		setGlassEnabled(false);
	} else {
		clearGeneration += 1;
		mode = 'off';
		setManualAtmosphere({ kind: 'off' });
		setGlassEnabled(false);
	}
	writeEnvironmentPreference(enabled ? 'on' : 'off');
	emit();
}

/**
 * A manual rain, heat, fog, storm, or clear scene still uses the shared toggle.
 * Snow intensity is left behind so the manual scene is the one on screen.
 */
export function enableEnvironmentForManual() {
	mode = 'auto';
	writeEnvironmentPreference('on');
	emit();
}

export function readManualAtmosphere(): ManualAtmosphere {
	return readManual().atmosphere;
}

/** Keeps the last successful reading and stamps it as fresh. A failed lookup should not call this. */
export function rememberSnowWeather(next: SnowWeather | null) {
	rememberObservation(next, Date.now());
	emit();
}

function emit() {
	const snapshot = readSnowSession();
	for (const listener of listeners) listener(snapshot);
}
