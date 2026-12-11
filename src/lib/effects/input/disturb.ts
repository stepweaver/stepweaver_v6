import { hash01 } from './hash';
import type { EnvForces } from './state';

/**
 * Shared velocity nudge for falling particles.
 * The nudge is a velocity that decays back toward zero, so a disturbance
 * lets go of a flake instead of permanently replacing its fall.
 * One reused particle is updated in place. Nothing here allocates.
 */

const POINTER_RADIUS = 96;
const POINTER_PUSH = 460;
const SCROLL_PUSH = 120;
const NUDGE_DECAY = 2.6;

type Nudged = { x: number; y: number; nudgeX: number; nudgeY: number };

export function disturbVelocity(particle: Nudged, index: number, env: EnvForces, dt: number) {
	const step = dt > 0 ? dt : 0;
	const decay = Math.exp(-NUDGE_DECAY * step);
	let nx = particle.nudgeX * decay;
	let ny = particle.nudgeY * decay;
	const blend = Math.min(1, step * 8);
	if (env.pointerStrength > 0.04) {
		const dx = particle.x - env.pointerX;
		const dy = particle.y - env.pointerY;
		const dist2 = dx * dx + dy * dy;
		if (dist2 < POINTER_RADIUS * POINTER_RADIUS) {
			const dist = Math.sqrt(dist2);
			const falloff = 1 - dist / POINTER_RADIUS;
			const push = env.pointerStrength * falloff;
			const turb = (hash01(index * 13 + 7) - 0.5) * 90 * push;
			const targetX = env.pointerDirX * POINTER_PUSH * push + turb;
			const targetY = env.pointerDirY * POINTER_PUSH * 0.35 * push;
			nx += (targetX - nx) * blend;
			ny += (targetY - ny) * blend;
		}
	}
	if (env.scrollStrength !== 0) {
		nx += env.scrollStrength * 28 * blend;
		ny += env.scrollStrength * SCROLL_PUSH * blend;
	}
	particle.nudgeX = clamp(nx, -420, 420);
	particle.nudgeY = clamp(ny, -140, 200);
}

function clamp(value: number, min: number, max: number): number {
	if (value < min) return min;
	if (value > max) return max;
	return value;
}
