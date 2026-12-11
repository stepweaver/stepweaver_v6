export type RainIntensity = 'light' | 'moderate' | 'heavy';
export type SnowIntensity = RainIntensity | 'blizzard';

/** One manual scene. `auto` follows Granger. `clear` stays calm on purpose. */
export type ManualAtmosphere =
	| { kind: 'auto' }
	| { kind: 'off' }
	| { kind: 'clear' }
	| { kind: 'snow'; intensity: SnowIntensity }
	| { kind: 'rain'; intensity: RainIntensity }
	| { kind: 'heat' }
	| { kind: 'fog' }
	| { kind: 'storm' };

export type ManualSnapshot = {
	atmosphere: ManualAtmosphere;
	glass: boolean;
};

type Listener = () => void;

const listeners = new Set<Listener>();
let atmosphere: ManualAtmosphere = { kind: 'auto' };
let glass = false;

export function readManual(): ManualSnapshot {
	return { atmosphere: cloneAtmosphere(atmosphere), glass };
}

export function setManualAtmosphere(next: ManualAtmosphere) {
	atmosphere = cloneAtmosphere(next);
	emit();
}

export function setGlassEnabled(next: boolean) {
	if (glass === next) return;
	glass = next;
	emit();
}

export function resetManual() {
	atmosphere = { kind: 'auto' };
	glass = false;
	emit();
}

export function subscribeManual(listener: Listener): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

function cloneAtmosphere(value: ManualAtmosphere): ManualAtmosphere {
	if (value.kind === 'snow') return { kind: 'snow', intensity: value.intensity };
	if (value.kind === 'rain') return { kind: 'rain', intensity: value.intensity };
	return { kind: value.kind };
}

function emit() {
	for (const listener of listeners) listener();
}
