import { STILL_ENV, type EnvForces } from '$lib/effects/input/state';
import {
	MAX_STEP_SECONDS,
	MOBILE_VIEWPORT_PX,
	wrapX,
	type Rng
} from '$lib/effects/snow/simulation';

/**
 * Optional windshield droplets. They grow, merge when they touch, then run downward.
 * The pool is fixed. Nothing here reads the page pixels.
 */

export const DESKTOP_DROPLETS = 36;
export const MOBILE_DROPLETS = 16;
export const MAX_TRAILS = 72;
const MAX_RADIUS = 7;

export type Droplet = {
	x: number;
	y: number;
	r: number;
	vy: number;
	active: boolean;
};

export type TrailMark = {
	x: number;
	y: number;
	life: number;
	active: boolean;
};

export type GlassWorld = {
	width: number;
	height: number;
	droplets: Droplet[];
	trails: TrailMark[];
	spawnDebt: number;
	rng: Rng;
};

export type GlassForces = {
	spawnPerSecond: number;
	windX: number;
};

export function dropletBudget(viewportWidth: number): number {
	return viewportWidth < MOBILE_VIEWPORT_PX ? MOBILE_DROPLETS : DESKTOP_DROPLETS;
}

export function createGlassWorld(
	width: number,
	height: number,
	rng: Rng = Math.random
): GlassWorld {
	const world: GlassWorld = {
		width: Math.max(1, width),
		height: Math.max(1, height),
		droplets: [],
		trails: [],
		spawnDebt: 0,
		rng
	};
	syncGlassViewport(world, width, height);
	while (world.trails.length < MAX_TRAILS) world.trails.push(inactiveTrail());
	return world;
}

export function syncGlassViewport(world: GlassWorld, width: number, height: number) {
	world.width = Math.max(1, width);
	world.height = Math.max(1, height);
	const budget = dropletBudget(world.width);
	if (world.droplets.length > budget) world.droplets.length = budget;
	while (world.droplets.length < budget) world.droplets.push(inactiveDroplet());
}

export function stepGlass(
	world: GlassWorld,
	dtSeconds: number,
	forces: GlassForces,
	env: EnvForces = STILL_ENV
) {
	const dt = Math.min(MAX_STEP_SECONDS, Math.max(0, dtSeconds));
	if (dt === 0) return;
	fadeTrails(world, dt);
	spawnDroplets(world, forces.spawnPerSecond * dt);
	for (const droplet of world.droplets) {
		if (!droplet.active) continue;
		const running = droplet.r >= 4.5;
		droplet.vy = running ? 22 + droplet.r * 9 : 1.5 + droplet.r * 0.4;
		if (!running) droplet.r = Math.min(MAX_RADIUS, droplet.r + dt * 0.35);
		droplet.y += droplet.vy * dt;
		droplet.x = wrapX(droplet.x + forces.windX * dt * 0.15, world.width);
		if (running) leaveTrail(world, droplet.x, droplet.y);
		if (droplet.y > world.height + 8) deactivate(droplet);
	}
	if (env.brush && env.pointerStrength > 0.15) clearNearPointer(world, env);
	mergeDroplets(world);
}

export function dismissGlass(world: GlassWorld) {
	world.spawnDebt = 0;
	for (const droplet of world.droplets) deactivate(droplet);
	for (const trail of world.trails) trail.active = false;
}

export function glassHasBody(world: GlassWorld): boolean {
	for (const droplet of world.droplets) {
		if (droplet.active) return true;
	}
	for (const trail of world.trails) {
		if (trail.active) return true;
	}
	return false;
}

function spawnDroplets(world: GlassWorld, amount: number) {
	if (amount <= 0) return;
	world.spawnDebt = Math.min(world.spawnDebt + amount, world.droplets.length);
	while (world.spawnDebt >= 1) {
		const droplet = world.droplets.find((entry) => !entry.active);
		if (!droplet) {
			world.spawnDebt = 0;
			break;
		}
		droplet.active = true;
		droplet.r = 1.5 + unit(world.rng) * 1.5;
		droplet.vy = 0;
		droplet.x = wrapX(unit(world.rng) * world.width, world.width);
		droplet.y = unit(world.rng) * world.height * 0.72;
		world.spawnDebt -= 1;
	}
}

/** A moving pointer wipes nearby moisture. Rainfall spawn grows the glass wet again. */
function clearNearPointer(world: GlassWorld, env: EnvForces) {
	for (const droplet of world.droplets) {
		if (!droplet.active) continue;
		const dx = droplet.x - env.pointerX;
		const dy = droplet.y - env.pointerY;
		const dist = Math.hypot(dx, dy);
		if (dist >= 42) continue;
		const falloff = 1 - dist / 42;
		if (droplet.r >= 4.2) {
			leaveTrail(world, droplet.x, droplet.y);
			droplet.x = wrapX(
				droplet.x + env.pointerDirX * 10 * falloff * env.pointerStrength,
				world.width
			);
		}
		droplet.r -= falloff * env.pointerStrength * 1.6;
		if (droplet.r < 1.1) deactivate(droplet);
	}
}

function mergeDroplets(world: GlassWorld) {
	const droplets = world.droplets;
	for (let i = 0; i < droplets.length; i++) {
		const left = droplets[i];
		if (!left?.active) continue;
		for (let j = i + 1; j < droplets.length; j++) {
			const right = droplets[j];
			if (!right?.active) continue;
			const dx = left.x - right.x;
			const dy = left.y - right.y;
			const reach = (left.r + right.r) * 0.85;
			if (dx * dx + dy * dy > reach * reach) continue;
			const host = left.r >= right.r ? left : right;
			const other = host === left ? right : left;
			host.r = Math.min(MAX_RADIUS, Math.sqrt(host.r * host.r + other.r * other.r));
			host.x = wrapX((host.x + other.x) / 2, world.width);
			host.y = (host.y + other.y) / 2;
			deactivate(other);
		}
	}
}

function leaveTrail(world: GlassWorld, x: number, y: number) {
	const mark = world.trails.find((entry) => !entry.active);
	if (!mark) {
		const oldest = world.trails.reduce((best, entry) => (entry.life < best.life ? entry : best));
		oldest.x = x;
		oldest.y = y;
		oldest.life = 0.85;
		oldest.active = true;
		return;
	}
	mark.active = true;
	mark.x = x;
	mark.y = y;
	mark.life = 0.85;
}

function fadeTrails(world: GlassWorld, dt: number) {
	for (const trail of world.trails) {
		if (!trail.active) continue;
		trail.life -= dt;
		if (trail.life <= 0) trail.active = false;
	}
}

function deactivate(droplet: Droplet) {
	droplet.active = false;
	droplet.r = 0;
	droplet.vy = 0;
	droplet.y = -1000;
}

function inactiveDroplet(): Droplet {
	return { x: 0, y: -1000, r: 0, vy: 0, active: false };
}

function inactiveTrail(): TrailMark {
	return { x: 0, y: 0, life: 0, active: false };
}

function unit(rng: Rng): number {
	const value = rng();
	if (!Number.isFinite(value)) return 0;
	if (value <= 0) return 0;
	if (value >= 1) return 1;
	return value;
}
