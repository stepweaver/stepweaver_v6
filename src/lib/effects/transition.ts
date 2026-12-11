/** Seconds to cover most of a change. Residuals keep settling after the blend arrives. */
export const TRANSITION_SECONDS = 2.4;

export type Blend = {
	snow: number;
	rain: number;
	heat: number;
	fog: number;
	storm: number;
	glass: number;
};

const KEYS: readonly (keyof Blend)[] = ['snow', 'rain', 'heat', 'fog', 'storm', 'glass'];

export function createBlend(): Blend {
	return { snow: 0, rain: 0, heat: 0, fog: 0, storm: 0, glass: 0 };
}

export function approachBlend(current: Blend, target: Blend, dtSeconds: number) {
	const dt = Number.isFinite(dtSeconds) ? Math.max(0, dtSeconds) : 0;
	const step = dt === 0 ? 0 : 1 - Math.exp(-dt / TRANSITION_SECONDS);
	for (const key of KEYS) {
		const next = current[key] + (target[key] - current[key]) * step;
		current[key] = Math.abs(next - target[key]) < 0.004 ? target[key] : next;
	}
}

export function blendIsIdle(blend: Blend): boolean {
	for (const key of KEYS) {
		if (blend[key] > 0.01) return false;
	}
	return true;
}
