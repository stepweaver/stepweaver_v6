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
const SNOW_POINTER_RADIUS = 160;
const SNOW_POINTER_PUSH = 760;
const SCROLL_PUSH = 120;
const NUDGE_DECAY = 2.6;

type Nudged = { x: number; y: number; nudgeX: number; nudgeY: number };

export function disturbVelocity(
	particle: Nudged,
	index: number,
	env: EnvForces,
	dt: number,
	profile: 'default' | 'snow' = 'default'
) {
	const step = dt > 0 ? dt : 0;
	const decay = Math.exp(-NUDGE_DECAY * step);
	let nx = particle.nudgeX * decay;
	let ny = particle.nudgeY * decay;
	const blend = Math.min(1, step * 8);
	const snow = profile === 'snow';
	const radius = snow ? SNOW_POINTER_RADIUS : POINTER_RADIUS;
	if (env.pointerStrength > 0.04) {
		const dx = particle.x - env.pointerX;
		const dy = particle.y - env.pointerY;
		const dist2 = dx * dx + dy * dy;
		if (dist2 < radius * radius) {
			const dist = Math.sqrt(dist2);
			const falloff = 1 - dist / radius;
			const push = (snow ? Math.sqrt(env.pointerStrength) : env.pointerStrength) * falloff;
			const turb = (hash01(index * 13 + 7) - 0.5) * 90 * push;
			let targetX = env.pointerDirX * POINTER_PUSH * push + turb;
			let targetY = env.pointerDirY * POINTER_PUSH * 0.35 * push;
			if (snow) {
				// Radial repulsion clears a path around the moving cursor, with a small wake.
				const awayX = dist > 0.001 ? dx / dist : env.pointerDirX;
				const awayY = dist > 0.001 ? dy / dist : env.pointerDirY;
				targetX = (awayX * 0.9 + env.pointerDirX * 0.25) * SNOW_POINTER_PUSH * push + turb;
				targetY = (awayY * 0.9 + env.pointerDirY * 0.25) * SNOW_POINTER_PUSH * push;
			}
			nx += (targetX - nx) * blend;
			ny += (targetY - ny) * blend;
		}
	}
	if (env.scrollStrength !== 0) {
		nx += env.scrollStrength * 28 * blend;
		ny += env.scrollStrength * SCROLL_PUSH * blend;
	}
	particle.nudgeX = clamp(nx, -420, 420);
	particle.nudgeY = snow ? clamp(ny, -220, 260) : clamp(ny, -140, 200);
}

function clamp(value: number, min: number, max: number): number {
	if (value < min) return min;
	if (value > max) return max;
	return value;
}
