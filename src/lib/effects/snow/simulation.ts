import type { SnowForces } from './types';

/**
 * Pixel snow on a height map.
 * Columns settle into their neighbors in stepped banks. This is not a rigid-body physics engine.
 */

export type Rng = () => number;

export const COLUMN_PX = 4;
/** Taller banks than the first snow pass. Columns still stop at this cap. */
export const MAX_GROUND_PX = 56;
export const MAX_SURFACE_PX = 24;
/** Neighbor columns may differ by one visible bank step before snow moves across. */
export const REPOSE_PX = 4;
export const ACCUMULATION_STEP_PX = 4;
export const MOBILE_FLAKES = 100;
export const DESKTOP_FLAKES = 300;
export const MAX_STEP_SECONDS = 0.05;

/** Same viewport cutoff the circuit board uses for its sprite budget. */
export const MOBILE_VIEWPORT_PX = 768;

export type SpriteKind = 'pixel' | 'cluster' | 'cross' | 'crystal';

export type Flake = {
	x: number;
	y: number;
	size: number;
	speed: number;
	drift: number;
	/** 0 is distant and slow. 1 is a foreground flake. */
	depth: number;
	kind: SpriteKind;
	variant: number;
	active: boolean;
};

export type HeightField = {
	key: string;
	originX: number;
	width: number;
	baselineY: number;
	maxHeight: number;
	columns: Float32Array;
};

export type SurfaceRect = {
	key: string;
	x: number;
	y: number;
	width: number;
};

export type SnowWorld = {
	width: number;
	height: number;
	flakes: Flake[];
	ground: HeightField;
	surfaces: HeightField[];
	spawnDebt: number;
	rng: Rng;
};

export function snowflakeBudget(viewportWidth: number): number {
	return viewportWidth < MOBILE_VIEWPORT_PX ? MOBILE_FLAKES : DESKTOP_FLAKES;
}

export function simulationAllowed(reducedMotion: boolean, documentHidden: boolean): boolean {
	return !reducedMotion && !documentHidden;
}

export function wrapX(x: number, width: number): number {
	if (!(width > 0) || !Number.isFinite(x)) return 0;
	const mod = x % width;
	return mod < 0 ? mod + width : mod;
}

export function createSnowWorld(width: number, height: number, rng: Rng = Math.random): SnowWorld {
	const world: SnowWorld = {
		width: 1,
		height: 1,
		flakes: [],
		ground: {
			key: 'ground',
			originX: 0,
			width: 1,
			baselineY: 1,
			maxHeight: MAX_GROUND_PX,
			columns: new Float32Array(1)
		},
		surfaces: [],
		spawnDebt: 0,
		rng
	};
	syncViewport(world, width, height);
	return world;
}

export function syncViewport(world: SnowWorld, width: number, height: number) {
	const safeWidth = Math.max(1, width);
	const safeHeight = Math.max(1, height);
	const count = Math.max(1, Math.ceil(safeWidth / COLUMN_PX));
	if (world.ground.columns.length !== count) {
		world.ground.columns = resampleColumns(world.ground.columns, count);
	}
	world.width = safeWidth;
	world.height = safeHeight;
	world.ground.originX = 0;
	world.ground.width = safeWidth;
	world.ground.baselineY = safeHeight;
	world.ground.maxHeight = MAX_GROUND_PX;
	resizeFlakes(world, snowflakeBudget(safeWidth));
}

export function syncSurfaces(world: SnowWorld, rects: readonly SurfaceRect[]) {
	const unused = world.surfaces;
	const next: HeightField[] = [];
	for (const rect of rects) {
		if (!(rect.width >= COLUMN_PX) || !Number.isFinite(rect.x) || !Number.isFinite(rect.y))
			continue;
		if (!surfaceIntersectsViewport(world, rect)) continue;
		const index = unused.findIndex((field) => field.key === rect.key);
		const existing = index >= 0 ? unused[index] : undefined;
		if (index >= 0) unused.splice(index, 1);
		next.push(fitSurface(existing, rect));
	}
	world.surfaces = next;
}

/**
 * A ledge that is fully above or fully beside the viewport is not a collider.
 * Snow already on a ledge is kept when that ledge only moves within view.
 */
export function surfaceIntersectsViewport(
	world: Pick<SnowWorld, 'width' | 'height'>,
	rect: Pick<SurfaceRect, 'x' | 'y' | 'width'>
): boolean {
	if (rect.y <= 0) return false;
	if (rect.x >= world.width) return false;
	if (rect.x + rect.width <= 0) return false;
	if (rect.y > world.height + MAX_SURFACE_PX) return false;
	return true;
}

/** Clears settled snow once, when a `snow clear` command advances the generation. */
export function consumeSnowClear(world: SnowWorld, seen: number, generation: number): number {
	if (generation === seen) return seen;
	clearAccumulation(world);
	return generation;
}

export function clearAccumulation(world: SnowWorld) {
	world.ground.columns.fill(0);
	for (const surface of world.surfaces) surface.columns.fill(0);
	for (const flake of world.flakes) deactivate(flake);
	world.spawnDebt = 0;
}

export function stepSnow(world: SnowWorld, dtSeconds: number, forces: SnowForces) {
	if (!(world.width > 0) || !(world.height > 0)) return;
	const dt = Math.min(MAX_STEP_SECONDS, Math.max(0, dtSeconds));
	if (dt === 0) return;
	meltField(world.ground, forces.meltPerSecond * dt);
	for (const surface of world.surfaces) meltField(surface, forces.meltPerSecond * dt);
	spawnFlakes(world, forces.spawnPerSecond * dt);
	const flakes = world.flakes;
	for (let i = 0; i < flakes.length; i++) {
		const flake = flakes[i];
		if (!flake?.active) continue;
		const nextX = wrapX(flake.x + (flake.drift + forces.windX) * dt, world.width);
		const nextY = flake.y + flake.speed * dt;
		const hit = firstHit(world, nextX, flake.y, nextY);
		if (hit) {
			const height = hit.field.columns[hit.column] ?? 0;
			hit.field.columns[hit.column] = height + flake.size;
			deactivate(flake);
			continue;
		}
		if (nextY > world.height + 8) {
			deactivate(flake);
			continue;
		}
		flake.x = nextX;
		flake.y = nextY;
	}
	relaxHeight(world.ground.columns, world.ground.maxHeight, REPOSE_PX);
	for (const surface of world.surfaces) {
		relaxHeight(surface.columns, surface.maxHeight, REPOSE_PX);
	}
}

export function relaxHeight(columns: Float32Array, maxHeight: number, repose: number) {
	const count = columns.length;
	for (let pass = 0; pass < 8; pass++) {
		let moved = false;
		for (let i = 0; i < count - 1; i++) {
			const diff = (columns[i] ?? 0) - (columns[i + 1] ?? 0);
			const excess = Math.abs(diff) - repose;
			if (excess <= 0.0001) continue;
			const transfer = excess / 2;
			if (diff > 0) {
				columns[i] = (columns[i] ?? 0) - transfer;
				columns[i + 1] = (columns[i + 1] ?? 0) + transfer;
			} else {
				columns[i] = (columns[i] ?? 0) + transfer;
				columns[i + 1] = (columns[i + 1] ?? 0) - transfer;
			}
			moved = true;
		}
		if (!moved) break;
	}
	for (let i = 0; i < count; i++) {
		const value = columns[i] ?? 0;
		columns[i] = Math.min(maxHeight, Math.max(0, value));
	}
}

export function snowHasBody(world: SnowWorld): boolean {
	for (const flake of world.flakes) {
		if (flake.active) return true;
	}
	if (fieldMass(world.ground) > 0.05) return true;
	for (const surface of world.surfaces) {
		if (fieldMass(surface) > 0.05) return true;
	}
	return false;
}

export function snowIsSettled(world: SnowWorld, forces: SnowForces): boolean {
	if (forces.spawnPerSecond > 0) return false;
	for (const flake of world.flakes) {
		if (flake.active) return false;
	}
	if (forces.meltPerSecond <= 0) return true;
	if (fieldMass(world.ground) > 0.05) return false;
	for (const surface of world.surfaces) {
		if (fieldMass(surface) > 0.05) return false;
	}
	return true;
}

export function resampleColumns(previous: Float32Array, count: number): Float32Array {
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

function fitSurface(existing: HeightField | undefined, rect: SurfaceRect): HeightField {
	const count = Math.max(1, Math.ceil(rect.width / COLUMN_PX));
	if (!existing) {
		return {
			key: rect.key,
			originX: rect.x,
			width: rect.width,
			baselineY: rect.y,
			maxHeight: MAX_SURFACE_PX,
			columns: new Float32Array(count)
		};
	}
	existing.key = rect.key;
	existing.originX = rect.x;
	existing.width = rect.width;
	existing.baselineY = rect.y;
	existing.maxHeight = MAX_SURFACE_PX;
	if (existing.columns.length !== count) {
		existing.columns = resampleColumns(existing.columns, count);
	}
	return existing;
}

function resizeFlakes(world: SnowWorld, budget: number) {
	if (world.flakes.length === budget) return;
	if (world.flakes.length > budget) {
		const kept: Flake[] = [];
		for (const flake of world.flakes) {
			if (flake.active && kept.length < budget) kept.push(flake);
		}
		for (const flake of world.flakes) {
			if (kept.length >= budget) break;
			if (!flake.active) kept.push(flake);
		}
		world.flakes = kept;
		return;
	}
	while (world.flakes.length < budget) world.flakes.push(inactiveFlake());
}

function spawnFlakes(world: SnowWorld, amount: number) {
	if (amount <= 0) return;
	world.spawnDebt = Math.min(world.spawnDebt + amount, world.flakes.length);
	while (world.spawnDebt >= 1) {
		const flake = takeInactive(world);
		if (!flake) {
			world.spawnDebt = Math.min(world.spawnDebt, world.flakes.length);
			break;
		}
		activate(flake, world);
		world.spawnDebt -= 1;
	}
}

function takeInactive(world: SnowWorld): Flake | null {
	for (const flake of world.flakes) {
		if (!flake.active) return flake;
	}
	return null;
}

function activate(flake: Flake, world: SnowWorld) {
	const appearance = rollAppearance(world.rng);
	flake.active = true;
	flake.kind = appearance.kind;
	flake.variant = Math.floor(unit(world.rng) * 4);
	flake.depth = appearance.depth;
	flake.size = appearance.size;
	flake.x = wrapX(unit(world.rng) * world.width, world.width);
	flake.y = -unit(world.rng) * 36 - appearance.size;
	// Speeds keep a heavy 40/s spawn under the desktop cap, and still separate
	// light, moderate, and heavy once the mobile spawn scale is applied.
	flake.speed = 100 + appearance.depth * 130;
	flake.drift = (unit(world.rng) - 0.5) * (10 + appearance.depth * 28);
}

function rollAppearance(rng: Rng): { kind: SpriteKind; size: number; depth: number } {
	const roll = unit(rng);
	const depthNoise = unit(rng);
	if (roll < 0.4) return { kind: 'pixel', size: 3, depth: depthNoise * 0.28 };
	if (roll < 0.7) {
		return { kind: 'cluster', size: roll < 0.55 ? 4 : 5, depth: 0.28 + depthNoise * 0.3 };
	}
	if (roll < 0.93) {
		return { kind: 'cross', size: roll < 0.82 ? 5 : 6, depth: 0.58 + depthNoise * 0.24 };
	}
	return { kind: 'crystal', size: 6, depth: 0.88 + depthNoise * 0.12 };
}

function unit(rng: Rng): number {
	const value = rng();
	if (!Number.isFinite(value)) return 0;
	if (value <= 0) return 0;
	if (value >= 1) return 1;
	return value;
}

function firstHit(
	world: SnowWorld,
	x: number,
	y0: number,
	y1: number
): { field: HeightField; column: number } | null {
	if (y1 < y0) return null;
	let bestField: HeightField | null = null;
	let bestColumn = -1;
	let bestTop = Number.POSITIVE_INFINITY;
	let bestBaseline = Number.POSITIVE_INFINITY;
	for (let i = 0; i <= world.surfaces.length; i++) {
		const field = i === world.surfaces.length ? world.ground : world.surfaces[i];
		if (!field) continue;
		const column = columnIndex(field, x);
		if (column < 0) continue;
		const height = field.columns[column] ?? 0;
		// A full ledge does not catch another flake. The flake keeps falling.
		if (height >= field.maxHeight - 0.05) continue;
		const top = field.baselineY - height;
		const higher = top < bestTop - 0.001;
		const tie = Math.abs(top - bestTop) <= 0.001 && field.baselineY < bestBaseline;
		if ((higher || tie) && y0 <= top && y1 >= top) {
			bestField = field;
			bestColumn = column;
			bestTop = top;
			bestBaseline = field.baselineY;
		}
	}
	if (!bestField || bestColumn < 0) return null;
	return { field: bestField, column: bestColumn };
}

function columnIndex(field: HeightField, x: number): number {
	if (!Number.isFinite(x) || x < field.originX || x >= field.originX + field.width) return -1;
	const index = Math.floor((x - field.originX) / COLUMN_PX);
	if (index < 0 || index >= field.columns.length) return -1;
	return index;
}

function meltField(field: HeightField, amount: number) {
	if (amount <= 0) return;
	const columns = field.columns;
	for (let i = 0; i < columns.length; i++) {
		columns[i] = Math.max(0, (columns[i] ?? 0) - amount);
	}
}

function deactivate(flake: Flake) {
	flake.active = false;
	flake.y = -1000;
	flake.speed = 0;
}

function inactiveFlake(): Flake {
	return {
		x: 0,
		y: -1000,
		size: 2,
		speed: 0,
		drift: 0,
		depth: 0,
		kind: 'pixel',
		variant: 0,
		active: false
	};
}

function fieldMass(field: HeightField): number {
	let sum = 0;
	for (const value of field.columns) sum += value;
	return sum;
}
