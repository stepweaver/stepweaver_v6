import type { SnowMode } from '$lib/effects/snow/types';

export type EnvironmentPreference = 'on' | 'off';

/** Granger, Indiana. Every visitor shares this observation. */
export const GRANGER_INDIANA = { lat: 41.753, lon: -86.111 } as const;

/** Same bound as the server weather cache. */
export const ENVIRONMENT_REFRESH_MS = 10 * 60 * 1000;

export const ENVIRONMENT_STORAGE_KEY = 'stepweaver-environment';

type Listener = () => void;

const listeners = new Set<Listener>();
let preference: EnvironmentPreference | null | undefined = undefined;

export function readEnvironmentPreference(): EnvironmentPreference | null {
	if (preference === undefined) preference = storedPreference();
	return preference;
}

export function writeEnvironmentPreference(next: EnvironmentPreference) {
	const previous = readEnvironmentPreference();
	preference = next;
	try {
		if (typeof localStorage !== 'undefined') localStorage.setItem(ENVIRONMENT_STORAGE_KEY, next);
	} catch {
		/* Storage can be blocked. This visit still follows the choice. */
	}
	if (previous !== next) emit();
}

export function resetEnvironmentPreference() {
	preference = undefined;
	try {
		if (typeof localStorage !== 'undefined') localStorage.removeItem(ENVIRONMENT_STORAGE_KEY);
	} catch {
		/* Storage can be blocked. The in-memory choice is already cleared. */
	}
	emit();
}

export function subscribeEnvironment(listener: Listener): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/**
 * No stored choice follows the visitor's motion setting.
 * An explicit On stays selected under reduced motion, but the effect still does not run.
 */
export function environmentControlPressed(
	reducedMotion: boolean,
	choice: EnvironmentPreference | null
): boolean {
	if (choice === 'on') return true;
	if (choice === 'off') return false;
	return !reducedMotion;
}

export function environmentEffectsVisible(input: {
	reducedMotion: boolean;
	preference: EnvironmentPreference | null;
	mode: SnowMode;
}): boolean {
	if (input.reducedMotion || input.preference === 'off' || input.mode === 'off') return false;
	return true;
}

export function environmentShouldRequest(input: {
	reducedMotion: boolean;
	hidden: boolean;
	preference: EnvironmentPreference | null;
	mode: SnowMode;
}): boolean {
	if (input.reducedMotion || input.hidden || input.preference === 'off' || input.mode === 'off') {
		return false;
	}
	return true;
}

function storedPreference(): EnvironmentPreference | null {
	if (typeof localStorage === 'undefined') return null;
	try {
		const value = localStorage.getItem(ENVIRONMENT_STORAGE_KEY);
		if (value === 'on' || value === 'off') return value;
	} catch {
		return null;
	}
	return null;
}

function emit() {
	for (const listener of listeners) listener();
}
