/**
 * Bounded pointer and scroll forces.
 * Sampling lives next to the browser events. This module only integrates samples.
 * A still pointer and a scroll jump contribute no wind.
 */

export const POINTER_DECAY_PER_SECOND = 4.5;
export const SCROLL_DECAY_PER_SECOND = 3.4;
/** One sample larger than this is a navigation jump, not a flick. */
export const SCROLL_JUMP_PX = 240;
export const MAX_POINTER_SPEED = 2400;
export const MAX_SCROLL_SPEED = 2800;

export type EnvInput = {
	pointerX: number;
	pointerY: number;
	pointerSeen: boolean;
	vx: number;
	vy: number;
	dirX: number;
	dirY: number;
	stillSeconds: number;
	strength: number;
	scrollY: number;
	scrollSeen: boolean;
	scrollStrength: number;
	brush: boolean;
};

export type EnvForces = {
	pointerX: number;
	pointerY: number;
	pointerStrength: number;
	pointerDirX: number;
	pointerDirY: number;
	scrollStrength: number;
	/** Settled-snow brushing. Touch pointers leave this off. */
	brush: boolean;
	stillSeconds: number;
};

export const STILL_ENV: EnvForces = {
	pointerX: 0,
	pointerY: 0,
	pointerStrength: 0,
	pointerDirX: 0,
	pointerDirY: 0,
	scrollStrength: 0,
	brush: false,
	stillSeconds: 0
};

export function createEnvInput(): EnvInput {
	return {
		pointerX: 0,
		pointerY: 0,
		pointerSeen: false,
		vx: 0,
		vy: 0,
		dirX: 1,
		dirY: 0,
		stillSeconds: 0,
		strength: 0,
		scrollY: 0,
		scrollSeen: false,
		scrollStrength: 0,
		brush: false
	};
}

export function createEnvForces(): EnvForces {
	return { ...STILL_ENV };
}

export function writeEnvForces(state: EnvInput, out: EnvForces): EnvForces {
	out.pointerX = state.pointerX;
	out.pointerY = state.pointerY;
	out.pointerStrength = state.strength;
	out.pointerDirX = state.dirX;
	out.pointerDirY = state.dirY;
	out.scrollStrength = state.scrollStrength;
	out.brush = state.brush;
	out.stillSeconds = state.stillSeconds;
	return out;
}

/**
 * Records a pointer sample.
 * The first sample and a stationary sample do not add force.
 * Touch updates position only, so a gesture is not a brush and does not make wind.
 */
export function notePointer(
	state: EnvInput,
	x: number,
	y: number,
	dt: number,
	pointerType: string
) {
	state.brush = pointerType === 'mouse' || pointerType === 'pen';
	if (!Number.isFinite(x) || !Number.isFinite(y)) return;
	if (pointerType === 'touch') {
		state.pointerX = x;
		state.pointerY = y;
		state.pointerSeen = true;
		state.vx = 0;
		state.vy = 0;
		state.strength = 0;
		return;
	}
	if (!state.pointerSeen || !(dt > 0)) {
		state.pointerX = x;
		state.pointerY = y;
		state.pointerSeen = true;
		return;
	}
	const dx = x - state.pointerX;
	const dy = y - state.pointerY;
	state.pointerX = x;
	state.pointerY = y;
	if (Math.hypot(dx, dy) < 0.5) {
		state.vx = 0;
		state.vy = 0;
		return;
	}
	const inv = 1 / Math.max(dt, 1 / 240);
	let vx = dx * inv;
	let vy = dy * inv;
	const speed = Math.hypot(vx, vy);
	if (speed > MAX_POINTER_SPEED) {
		const scale = MAX_POINTER_SPEED / speed;
		vx *= scale;
		vy *= scale;
	}
	state.vx = state.vx * 0.35 + vx * 0.65;
	state.vy = state.vy * 0.35 + vy * 0.65;
	const smoothed = Math.hypot(state.vx, state.vy);
	if (smoothed <= 36) return;
	state.dirX = state.vx / smoothed;
	state.dirY = state.vy / smoothed;
	state.stillSeconds = 0;
	const gain = Math.min(1, (smoothed - 36) / 1100);
	state.strength = Math.min(1, Math.max(state.strength, gain));
}

/** Returns true when the scroll position changed. An unchanged sample is ignored. */
export function noteScroll(state: EnvInput, scrollY: number, dt: number): boolean {
	if (!Number.isFinite(scrollY)) return false;
	if (!state.scrollSeen || !(dt > 0)) {
		state.scrollY = scrollY;
		state.scrollSeen = true;
		return state.scrollSeen;
	}
	if (scrollY === state.scrollY) return false;
	const dy = scrollY - state.scrollY;
	state.scrollY = scrollY;
	if (Math.abs(dy) >= SCROLL_JUMP_PX) return true;
	const speed = dy / Math.max(dt, 1 / 240);
	const clamped = clamp(speed, -MAX_SCROLL_SPEED, MAX_SCROLL_SPEED);
	const norm = clamped / MAX_SCROLL_SPEED;
	state.scrollStrength = clamp(state.scrollStrength * 0.45 + norm * 0.9, -1, 1);
	return true;
}

export function decayEnvInput(state: EnvInput, dt: number) {
	const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
	state.stillSeconds += step;
	const pointerKeep = Math.exp(-POINTER_DECAY_PER_SECOND * step);
	state.strength *= pointerKeep;
	state.vx *= pointerKeep;
	state.vy *= pointerKeep;
	if (state.strength < 0.02) state.strength = 0;
	if (Math.hypot(state.vx, state.vy) < 8) {
		state.vx = 0;
		state.vy = 0;
	}
	const scrollKeep = Math.exp(-SCROLL_DECAY_PER_SECOND * step);
	state.scrollStrength *= scrollKeep;
	if (Math.abs(state.scrollStrength) < 0.02) state.scrollStrength = 0;
}

function clamp(value: number, min: number, max: number): number {
	if (value < min) return min;
	if (value > max) return max;
	return value;
}
