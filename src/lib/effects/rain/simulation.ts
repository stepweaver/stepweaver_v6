import { disturbVelocity } from '$lib/effects/input/disturb';
import { STILL_ENV, type EnvForces } from '$lib/effects/input/state';
import {
	COLUMN_PX,
	MAX_STEP_SECONDS,
	MOBILE_VIEWPORT_PX,
	surfaceIntersectsViewport,
	wrapX,
	type Rng,
	type SurfaceRect
} from '$lib/effects/snow/simulation';

/**
 * Pixel rain on the same cached ledges snow uses.
 * A drop is removed on impact. Wetness stays behind and dries on its own.
 */

export const RAIN_SPAWN_PER_SECOND: Record<'light' | 'moderate' | 'heavy', number> = {
	light: 28,
	moderate: 70,
	heavy: 130
};

export const RAIN_MOBILE_SCALE = 0.42;
export const DESKTOP_DROPS = 200;
export const MOBILE_DROPS = 80;
export const MAX_SPLASHES = 40;

export type RainForces = {
	spawnPerSecond: number;
	windX: number;
	dryPerSecond: number;
};

export type Drop = {
	x: number;
	y: number;
	length: number;
	speed: number;
	drift: number;
	nudgeX: number;
	nudgeY: number;
	/** -1 or 1. The streak steps this way. */
	lean: number;
	depth: number;
	active: boolean;
};

export type Splash = {
	x: number;
	y: number;
	age: number;
	life: number;
	span: number;
	active: boolean;
};

export type WetField = {
	key: string;
	originX: number;
	width: number;
	baselineY: number;
	columns: Float32Array;
};

export type RainWorld = {
	width: number;
	height: number;
	drops: Drop[];
	splashes: Splash[];
	ground: WetField;
	surfaces: WetField[];
	spawnDebt: number;
	rng: Rng;
};

export function raindropBudget(viewportWidth: number): number {
	return viewportWidth < MOBILE_VIEWPORT_PX ? MOBILE_DROPS : DESKTOP_DROPS;
}

export function createRainWorld(width: number, height: number, rng: Rng = Math.random): RainWorld {
	const world: RainWorld = {
		width: 1,
		height: 1,
		drops: [],
		splashes: [],
		ground: wetField('ground', 0, 1, 1, 1),
		surfaces: [],
		spawnDebt: 0,
		rng
	};
	syncRainViewport(world, width, height);
	while (world.splashes.length < MAX_SPLASHES) world.splashes.push(inactiveSplash());
	return world;
}

export function syncRainViewport(world: RainWorld, width: number, height: number) {
	const safeWidth = Math.max(1, width);
	const safeHeight = Math.max(1, height);
	const count = Math.max(1, Math.ceil(safeWidth / COLUMN_PX));
	if (world.ground.columns.length !== count) {
		world.ground.columns = resampleWet(world.ground.columns, count);
	}
	world.width = safeWidth;
	world.height = safeHeight;
	world.ground.originX = 0;
	world.ground.width = safeWidth;
	world.ground.baselineY = safeHeight;
	resizeDrops(world, raindropBudget(safeWidth));
}

export function syncRainSurfaces(world: RainWorld, rects: readonly SurfaceRect[]) {
	const unused = world.surfaces;
	const next: WetField[] = [];
	for (const rect of rects) {
		if (!(rect.width >= COLUMN_PX) || !Number.isFinite(rect.x) || !Number.isFinite(rect.y))
			continue;
		if (!surfaceIntersectsViewport(world, rect)) continue;
		const index = unused.findIndex((field) => field.key === rect.key);
		const existing = index >= 0 ? unused[index] : undefined;
		if (index >= 0) unused.splice(index, 1);
		next.push(fitWet(existing, rect));
	}
	world.surfaces = next;
}

export function stepRain(
	world: RainWorld,
	dtSeconds: number,
	forces: RainForces,
	env: EnvForces = STILL_ENV
) {
	if (!(world.width > 0) || !(world.height > 0)) return;
	const dt = Math.min(MAX_STEP_SECONDS, Math.max(0, dtSeconds));
	if (dt === 0) return;
	dryField(world.ground, forces.dryPerSecond * dt);
	for (const surface of world.surfaces) dryField(surface, forces.dryPerSecond * dt);
	ageSplashes(world, dt);
	spawnDrops(world, forces.spawnPerSecond * dt, forces.windX);
	const drops = world.drops;
	for (let i = 0; i < drops.length; i++) {
		const drop = drops[i];
		if (!drop?.active) continue;
		disturbVelocity(drop, i, env, dt);
		const nextX = wrapX(drop.x + (drop.drift + forces.windX + drop.nudgeX) * dt, world.width);
		const nextY = drop.y + (drop.speed + drop.nudgeY) * dt;
		drop.lean = drop.drift + forces.windX >= 0 ? 1 : -1;
		const hit = firstWetHit(world, nextX, drop.y, nextY);
		if (hit) {
			const column = columnIndex(hit, nextX);
			if (column >= 0) {
				const amount = hit.columns[column] ?? 0;
				hit.columns[column] = Math.min(1, amount + 0.2 + drop.depth * 0.15);
			}
			spawnSplash(world, nextX, hit.baselineY);
			deactivateDrop(drop);
			continue;
		}
		if (nextY > world.height + 12) {
			deactivateDrop(drop);
			continue;
		}
		drop.x = nextX;
		drop.y = nextY;
	}
}

export function rainHasBody(world: RainWorld): boolean {
	for (const drop of world.drops) {
		if (drop.active) return true;
	}
	for (const splash of world.splashes) {
		if (splash.active) return true;
	}
	if (wetMass(world.ground) > 0.02) return true;
	for (const surface of world.surfaces) {
		if (wetMass(surface) > 0.02) return true;
	}
	return false;
}

function spawnDrops(world: RainWorld, amount: number, windX: number) {
	if (amount <= 0) return;
	world.spawnDebt = Math.min(world.spawnDebt + amount, world.drops.length);
	while (world.spawnDebt >= 1) {
		const drop = takeInactive(world);
		if (!drop) {
			world.spawnDebt = Math.min(world.spawnDebt, world.drops.length);
			break;
		}
		activateDrop(drop, world, windX);
		world.spawnDebt -= 1;
	}
}

function activateDrop(drop: Drop, world: RainWorld, windX: number) {
	const depth = unit(world.rng);
	drop.active = true;
	drop.depth = depth;
	drop.length = depth < 0.35 ? 3 : depth < 0.75 ? 5 : 8;
	drop.speed = 220 + depth * 420;
	drop.drift = (unit(world.rng) - 0.5) * 16;
	drop.nudgeX = 0;
	drop.nudgeY = 0;
	drop.lean = drop.drift + windX >= 0 ? 1 : -1;
	drop.x = wrapX(unit(world.rng) * world.width, world.width);
	drop.y = -unit(world.rng) * 48 - drop.length * 2;
}

function firstWetHit(world: RainWorld, x: number, y0: number, y1: number): WetField | null {
	if (y1 < y0) return null;
	let best: WetField | null = null;
	let bestTop = Number.POSITIVE_INFINITY;
	for (let i = 0; i <= world.surfaces.length; i++) {
		const field = i === world.surfaces.length ? world.ground : world.surfaces[i];
		if (!field) continue;
		if (columnIndex(field, x) < 0) continue;
		const top = field.baselineY;
		if (y0 <= top && y1 >= top && top < bestTop) {
			best = field;
			bestTop = top;
		}
	}
	return best;
}

function spawnSplash(world: RainWorld, x: number, y: number) {
	const splash = world.splashes.find((entry) => !entry.active);
	if (!splash) return;
	splash.active = true;
	splash.x = x;
	splash.y = y;
	splash.age = 0;
	splash.life = 0.28 + unit(world.rng) * 0.12;
	splash.span = 2 + Math.floor(unit(world.rng) * 3);
}

function ageSplashes(world: RainWorld, dt: number) {
	for (const splash of world.splashes) {
		if (!splash.active) continue;
		splash.age += dt;
		if (splash.age >= splash.life) splash.active = false;
	}
}

function dryField(field: WetField, amount: number) {
	if (amount <= 0) return;
	const columns = field.columns;
	for (let i = 0; i < columns.length; i++) {
		columns[i] = Math.max(0, (columns[i] ?? 0) - amount);
	}
}

function fitWet(existing: WetField | undefined, rect: SurfaceRect): WetField {
	const count = Math.max(1, Math.ceil(rect.width / COLUMN_PX));
	if (!existing) return wetField(rect.key, rect.x, rect.width, rect.y, count);
	existing.key = rect.key;
	existing.originX = rect.x;
	existing.width = rect.width;
	existing.baselineY = rect.y;
	if (existing.columns.length !== count) existing.columns = resampleWet(existing.columns, count);
	return existing;
}

function wetField(
	key: string,
	originX: number,
	width: number,
	baselineY: number,
	count: number
): WetField {
	return { key, originX, width, baselineY, columns: new Float32Array(Math.max(1, count)) };
}

function resampleWet(previous: Float32Array, count: number): Float32Array {
	const next = new Float32Array(Math.max(0, count));
	if (previous.length === 0 || next.length === 0) return next;
	if (previous.length === next.length) {
		next.set(previous);
		return next;
	}
	for (let i = 0; i < next.length; i++) {
		const src = Math.min(previous.length - 1, Math.floor((i * previous.length) / next.length));
		next[i] = previous[src] ?? 0;
	}
	return next;
}

function columnIndex(field: WetField, x: number): number {
	if (!Number.isFinite(x) || x < field.originX || x >= field.originX + field.width) return -1;
	const index = Math.floor((x - field.originX) / COLUMN_PX);
	if (index < 0 || index >= field.columns.length) return -1;
	return index;
}

function resizeDrops(world: RainWorld, budget: number) {
	if (world.drops.length === budget) return;
	if (world.drops.length > budget) {
		const kept: Drop[] = [];
		for (const drop of world.drops) {
			if (drop.active && kept.length < budget) kept.push(drop);
		}
		for (const drop of world.drops) {
			if (kept.length >= budget) break;
			if (!drop.active) kept.push(drop);
		}
		world.drops = kept;
		return;
	}
	while (world.drops.length < budget) world.drops.push(inactiveDrop());
}

function takeInactive(world: RainWorld): Drop | null {
	for (const drop of world.drops) {
		if (!drop.active) return drop;
	}
	return null;
}

function deactivateDrop(drop: Drop) {
	drop.active = false;
	drop.y = -1000;
	drop.speed = 0;
	drop.nudgeX = 0;
	drop.nudgeY = 0;
}

function inactiveDrop(): Drop {
	return {
		x: 0,
		y: -1000,
		length: 3,
		speed: 0,
		drift: 0,
		nudgeX: 0,
		nudgeY: 0,
		lean: 1,
		depth: 0,
		active: false
	};
}

function inactiveSplash(): Splash {
	return { x: 0, y: 0, age: 0, life: 0, span: 2, active: false };
}

function wetMass(field: WetField): number {
	let sum = 0;
	for (const value of field.columns) sum += value;
	return sum;
}

function unit(rng: Rng): number {
	const value = rng();
	if (!Number.isFinite(value)) return 0;
	if (value <= 0) return 0;
	if (value >= 1) return 1;
	return value;
}
