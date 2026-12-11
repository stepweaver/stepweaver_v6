import { STILL_ENV, type EnvForces } from '$lib/effects/input/state';
import { MOBILE_VIEWPORT_PX, wrapX, type Rng } from '$lib/effects/snow/simulation';

/**
 * Heat, fog, and thunder are a handful of pixel marks.
 * They do not sample the page and they do not use a full-frame filter.
 */

export const DESKTOP_HEAT = 24;
export const MOBILE_HEAT = 10;
export const DESKTOP_HAZE = 8;
export const MOBILE_HAZE = 4;
export const DESKTOP_WISPS = 14;
export const MOBILE_WISPS = 7;

export const BOLT_DURATION_MS = 1500;
export const BOLT_MIN_GAP_MS = 6500;
export const BOLT_GAP_SPAN_MS = 8000;

export type HeatColumn = { x: number; y: number; speed: number; phase: number };
export type HazeMote = { x: number; y: number; w: number; h: number; speed: number };
export type FogWisp = {
	x: number;
	y: number;
	w: number;
	h: number;
	speed: number;
	alpha: number;
	disturbX: number;
	disturbY: number;
};

export type HeatField = { columns: HeatColumn[]; motes: HazeMote[] };
export type FogField = { wisps: FogWisp[] };

export type StormClock = {
	nextAt: number;
	startedAt: number;
};

export function createHeatField(width: number, height: number, rng: Rng = Math.random): HeatField {
	const columns = width < MOBILE_VIEWPORT_PX ? MOBILE_HEAT : DESKTOP_HEAT;
	const motes = width < MOBILE_VIEWPORT_PX ? MOBILE_HAZE : DESKTOP_HAZE;
	const field: HeatField = { columns: [], motes: [] };
	for (let i = 0; i < columns; i++) {
		field.columns.push({
			x: unit(rng) * width,
			y: unit(rng) * height,
			speed: 18 + unit(rng) * 28,
			phase: unit(rng) * 4
		});
	}
	for (let i = 0; i < motes; i++) {
		field.motes.push({
			x: unit(rng) * width,
			y: height * (0.45 + unit(rng) * 0.5),
			w: 12 + Math.floor(unit(rng) * 5) * 4,
			h: 4 + Math.floor(unit(rng) * 2) * 2,
			speed: 6 + unit(rng) * 10
		});
	}
	return field;
}

export function createFogField(width: number, height: number, rng: Rng = Math.random): FogField {
	const count = width < MOBILE_VIEWPORT_PX ? MOBILE_WISPS : DESKTOP_WISPS;
	const wisps: FogWisp[] = [];
	for (let i = 0; i < count; i++) {
		wisps.push({
			x: unit(rng) * width,
			y: height * (0.08 + unit(rng) * 0.84),
			w: 24 + Math.floor(unit(rng) * 8) * 8,
			h: 8 + Math.floor(unit(rng) * 3) * 4,
			speed: 4 + unit(rng) * 10,
			alpha: 0.05 + unit(rng) * 0.07,
			disturbX: 0,
			disturbY: 0
		});
	}
	return { wisps };
}

export function createStormClock(now: number, rng: Rng = Math.random): StormClock {
	// The first bloom can arrive quickly. Later bolts keep the long gap.
	return { nextAt: now + 900 + unit(rng) * 500, startedAt: -1 };
}

export function stepHeat(
	field: HeatField,
	dt: number,
	width: number,
	height: number,
	env: EnvForces = STILL_ENV
) {
	for (const column of field.columns) {
		column.y -= column.speed * dt;
		column.phase = (column.phase + dt * 5) % 4;
		if (column.y < -24) column.y = height + 8;
	}
	for (const mote of field.motes) {
		mote.x = wrapX(mote.x + mote.speed * dt, Math.max(1, width));
	}
	// A nearby pointer only nudges the shimmer phase. Column positions stay on their path,
	// and nothing here moves DOM text.
	if (env.pointerStrength < 0.5) return;
	for (const column of field.columns) {
		const dx = column.x - env.pointerX;
		const dy = column.y - env.pointerY;
		if (dx * dx + dy * dy > 80 * 80) continue;
		column.phase += Math.min(0.12, env.pointerStrength * dt);
	}
}

export function stepFog(field: FogField, dt: number, width: number, env: EnvForces = STILL_ENV) {
	const decay = Math.exp(-1.8 * Math.max(0, dt));
	const blend = Math.min(1, Math.max(0, dt) * 6);
	for (const wisp of field.wisps) {
		wisp.x = wrapX(wisp.x + wisp.speed * dt, Math.max(1, width));
		wisp.disturbX *= decay;
		wisp.disturbY *= decay;
		if (env.pointerStrength > 0.08) {
			const dx = wisp.x - env.pointerX;
			const dy = wisp.y - env.pointerY;
			const dist2 = dx * dx + dy * dy;
			if (dist2 < 140 * 140) {
				const falloff = 1 - Math.sqrt(dist2) / 140;
				wisp.disturbX += env.pointerDirX * 22 * falloff * env.pointerStrength;
				wisp.disturbY += env.pointerDirY * 10 * falloff * env.pointerStrength;
			}
		}
		wisp.disturbX += env.scrollStrength * 10 * blend;
		wisp.disturbX = clamp(wisp.disturbX, -28, 28);
		wisp.disturbY = clamp(wisp.disturbY, -16, 16);
	}
}

function clamp(value: number, min: number, max: number): number {
	if (value < min) return min;
	if (value > max) return max;
	return value;
}

/** Slow bloom, then a softer second hump. The gap before the next bolt is at least 6.5s. */
export function boltAlpha(elapsedMs: number): number {
	if (!Number.isFinite(elapsedMs) || elapsedMs < 0 || elapsedMs >= BOLT_DURATION_MS) return 0;
	if (elapsedMs < 280) return (elapsedMs / 280) * 0.15;
	if (elapsedMs < 900) return 0.15 + (0.02 - 0.15) * ((elapsedMs - 280) / 620);
	const t = Math.min(1, (elapsedMs - 900) / 600);
	return Math.sin(t * Math.PI) * 0.07;
}

export function boltGap(rng: Rng): number {
	return BOLT_MIN_GAP_MS + unit(rng) * BOLT_GAP_SPAN_MS;
}

export function stepStorm(clock: StormClock, now: number, enabled: boolean, rng: Rng): number {
	if (!enabled) {
		if (clock.startedAt >= 0) clock.nextAt = now + boltGap(rng);
		clock.startedAt = -1;
		return 0;
	}
	if (clock.startedAt < 0 && now >= clock.nextAt) clock.startedAt = now;
	if (clock.startedAt < 0) return 0;
	const elapsed = now - clock.startedAt;
	if (elapsed >= BOLT_DURATION_MS) {
		clock.startedAt = -1;
		clock.nextAt = now + boltGap(rng);
		return 0;
	}
	return boltAlpha(elapsed);
}

function unit(rng: Rng): number {
	const value = rng();
	if (!Number.isFinite(value)) return 0;
	if (value <= 0) return 0;
	if (value >= 1) return 1;
	return value;
}
