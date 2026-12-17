import { hash01 } from '$lib/effects/input/hash';
import { disturbVelocity } from '$lib/effects/input/disturb';
import { STILL_ENV, type EnvForces } from '$lib/effects/input/state';
import type { SnowForces } from './types';

/**
 * Pixel snow on a height map.
 * Columns keep a slope until it is steep enough to avalanche. This is not a rigid-body engine.
 *
 * Mass leaves a column only by moving into a neighbor, by becoming a loose flake,
 * by melting, by `snow clear`, or as overflow when a column and its neighbors are
 * already at their ceiling. Overflow is counted on the world.
 */

export type Rng = () => number;

export const COLUMN_PX = 4;
/** Usability ceiling. A tall viewport does not grow a wall of snow. */
export const MAX_GROUND_PX = 156;
/** Share of the viewport a ground bank may reach before the usability ceiling. */
export const GROUND_FRACTION = 0.17;
export const MAX_SURFACE_PX = 48;
/** Columns may differ by about this much before a face is treated as unstable. */
export const REPOSE_PX = 12;
export const ACCUMULATION_STEP_PX = 4;
export const MOBILE_FLAKES = 100;
export const DESKTOP_FLAKES = 300;
export const MAX_STEP_SECONDS = 0.05;
/** Loose flakes released by a brush, an avalanche, or a moving surface in one step. */
export const MAX_DISLODGE_PER_STEP = 3;
/** Off-screen ledges kept in memory. The smallest drifts are dropped past this bound. */
export const MAX_RETAINED_SURFACES = 24;
/** A ledge has to jump this far in one measurement before it sheds loose snow. */
const TRAVEL_DISLODGE_PX = 140;

/** Same viewport cutoff the circuit board uses for its sprite budget. */
export const MOBILE_VIEWPORT_PX = 768;

export type SpriteKind = 'pixel' | 'cluster' | 'cross' | 'crystal';

export type Flake = {
	x: number;
	y: number;
	size: number;
	speed: number;
	drift: number;
	/** Extra velocity from the pointer or scroll. It decays back to zero. */
	nudgeX: number;
	nudgeY: number;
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
	/** Snow on ledges that are temporarily off-screen or out of the last measurement. */
	retained: HeightField[];
	/** Mass discarded because a full neighborhood could not hold it, or the registry evicted it. */
	overflow: number;
	depositPhase: number;
	spawnDebt: number;
	rng: Rng;
};

export function snowflakeBudget(viewportWidth: number): number {
	return viewportWidth < MOBILE_VIEWPORT_PX ? MOBILE_FLAKES : DESKTOP_FLAKES;
}

export function simulationAllowed(reducedMotion: boolean, documentHidden: boolean): boolean {
	return !reducedMotion && !documentHidden;
}

export function groundCap(viewportHeight: number): number {
	const height = Math.max(1, viewportHeight);
	const target = Math.round(height * GROUND_FRACTION);
	const usability = Math.min(MAX_GROUND_PX, Math.round(height * 0.2));
	return Math.max(COLUMN_PX, Math.min(usability, Math.max(target, COLUMN_PX)));
}

/** Room above a ledge, capped where the ledge has space to hold a drift. */
export function surfaceCap(baselineY: number): number {
	const room = Math.max(0, baselineY - 8);
	return Math.min(MAX_SURFACE_PX, room);
}

/**
 * Low-frequency preference in [0, 1). Nearby columns agree. The phase drifts slowly,
 * so the favored mounds migrate instead of locking to one silhouette.
 */
export function columnPreference(column: number, phase: number): number {
	const x = column * 0.065 + phase;
	const i = Math.floor(x);
	const f = x - i;
	const u = f * f * (3 - 2 * f);
	return hash01(i) * (1 - u) + hash01(i + 1) * u;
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
		retained: [],
		overflow: 0,
		depositPhase: 0,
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
	world.ground.maxHeight = groundCap(safeHeight);
	resizeFlakes(world, snowflakeBudget(safeWidth));
}

export function syncSurfaces(world: SnowWorld, rects: readonly SurfaceRect[]) {
	const fields: HeightField[] = [];
	const claimed: boolean[] = [];
	for (const field of world.surfaces) {
		fields.push(field);
		claimed.push(false);
	}
	for (const field of world.retained) {
		fields.push(field);
		claimed.push(false);
	}
	const next: HeightField[] = [];
	const kept: HeightField[] = [];
	for (const rect of rects) {
		if (!(rect.width >= COLUMN_PX) || !Number.isFinite(rect.x) || !Number.isFinite(rect.y))
			continue;
		let found = -1;
		for (let i = 0; i < fields.length; i++) {
			if (claimed[i]) continue;
			if (fields[i]?.key === rect.key) {
				found = i;
				break;
			}
		}
		const existing = found >= 0 ? fields[found] : undefined;
		if (!existing && !surfaceIntersectsViewport(world, rect)) continue;
		if (found >= 0) claimed[found] = true;
		const dx = existing ? rect.x - existing.originX : 0;
		const dy = existing ? rect.y - existing.baselineY : 0;
		const field = fitSurface(existing, rect);
		if (surfaceIntersectsViewport(world, rect)) {
			if (existing) dislodgeFromTravel(world, field, dx, dy);
			next.push(field);
		} else if (fieldMass(field) > 0.05) {
			kept.push(field);
		}
	}
	for (let i = 0; i < fields.length; i++) {
		if (claimed[i]) continue;
		const field = fields[i];
		if (field && fieldMass(field) > 0.05) kept.push(field);
	}
	while (kept.length > MAX_RETAINED_SURFACES) {
		let smallest = 0;
		let mass = Number.POSITIVE_INFINITY;
		for (let i = 0; i < kept.length; i++) {
			const entry = kept[i];
			const nextMass = entry ? fieldMass(entry) : 0;
			if (nextMass < mass) {
				mass = nextMass;
				smallest = i;
			}
		}
		const dropped = kept.splice(smallest, 1)[0];
		if (dropped) world.overflow += fieldMass(dropped);
	}
	world.surfaces = next;
	world.retained = kept;
}

/**
 * A ledge that is fully above or fully beside the viewport is not a collider.
 * Its snow stays in the retained registry when it already has some.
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
	for (const surface of world.retained) surface.columns.fill(0);
	world.retained = [];
	world.overflow = 0;
	for (const flake of world.flakes) deactivate(flake);
	world.spawnDebt = 0;
}

export function stepSnow(
	world: SnowWorld,
	dtSeconds: number,
	forces: SnowForces,
	env: EnvForces = STILL_ENV
) {
	if (!(world.width > 0) || !(world.height > 0)) return;
	const dt = Math.min(MAX_STEP_SECONDS, Math.max(0, dtSeconds));
	if (dt === 0) return;
	world.depositPhase += dt * 0.004;
	meltField(world.ground, forces.meltPerSecond * dt);
	for (const surface of world.surfaces) meltField(surface, forces.meltPerSecond * dt);
	for (const surface of world.retained) meltField(surface, forces.meltPerSecond * dt);
	spawnFlakes(world, forces.spawnPerSecond * dt);
	let dislodged = 0;
	const flakes = world.flakes;
	for (let i = 0; i < flakes.length; i++) {
		const flake = flakes[i];
		if (!flake?.active) continue;
		disturbVelocity(flake, i, env, dt, 'snow');
		const nextX = wrapX(flake.x + (flake.drift + forces.windX + flake.nudgeX) * dt, world.width);
		const nextY = flake.y + (flake.speed + flake.nudgeY) * dt;
		const hit = firstHit(world, nextX, flake.y, nextY);
		if (hit) {
			depositSnow(hit.field, hit.column, flake.size, forces.windX);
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
	if (env.brush) dislodged = brushSettled(world, env, dislodged);
	const groundTrickle = 0.055;
	world.overflow += relaxHeight(
		world.ground.columns,
		world.ground.maxHeight,
		REPOSE_PX,
		world.depositPhase,
		groundTrickle
	);
	for (const surface of world.surfaces) {
		dislodged = avalancheLoose(world, surface, dislodged);
		world.overflow += relaxHeight(
			surface.columns,
			surface.maxHeight,
			REPOSE_PX * 0.75,
			world.depositPhase + keyPhase(surface.key),
			0.12
		);
	}
	for (const surface of world.retained) {
		world.overflow += relaxHeight(
			surface.columns,
			surface.maxHeight,
			REPOSE_PX * 0.75,
			world.depositPhase + keyPhase(surface.key),
			0.12
		);
	}
	avalancheLoose(world, world.ground, dislodged);
}

/**
 * Moves fresh mass onto a column, with a fraction shifted one column downwind.
 * The shifted part stays on the field. Wind does not destroy snow.
 */
export function depositSnow(field: HeightField, column: number, mass: number, windX: number) {
	if (!(mass > 0) || column < 0 || column >= field.columns.length) return;
	const bias = clamp(windX / 140, -0.45, 0.45);
	const shifted = mass * Math.abs(bias);
	const stay = mass - shifted;
	const dir = bias >= 0 ? 1 : -1;
	addColumn(field, column, stay);
	const neighbor = column + dir;
	if (neighbor >= 0 && neighbor < field.columns.length) addColumn(field, neighbor, shifted);
	else addColumn(field, column, shifted);
}

export function relaxHeight(
	columns: Float32Array,
	maxHeight: number,
	repose: number,
	phase = 0,
	trickle = 0.055
): number {
	flowTowardPreference(columns, phase, trickle);
	avalanche(columns, repose);
	return shedToCeiling(columns, maxHeight, phase);
}

export function snowHasBody(world: SnowWorld): boolean {
	for (const flake of world.flakes) {
		if (flake.active) return true;
	}
	if (fieldMass(world.ground) > 0.05) return true;
	for (const surface of world.surfaces) {
		if (fieldMass(surface) > 0.05) return true;
	}
	for (const surface of world.retained) {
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
	for (const surface of world.retained) {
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

/** Preference ceiling. Short viewports keep a flat cap so a flake can still land whole. */
export function columnLimit(column: number, phase: number, maxHeight: number): number {
	if (!(maxHeight > 16)) return Math.max(0, maxHeight);
	const pref = columnPreference(column, phase);
	const shaped = maxHeight * (0.5 + 0.5 * pref);
	return Math.min(maxHeight, Math.max(16, shaped));
}

function fitSurface(existing: HeightField | undefined, rect: SurfaceRect): HeightField {
	const count = Math.max(1, Math.ceil(rect.width / COLUMN_PX));
	const maxHeight = surfaceCap(rect.y);
	if (!existing) {
		return {
			key: rect.key,
			originX: rect.x,
			width: rect.width,
			baselineY: rect.y,
			maxHeight,
			columns: new Float32Array(count)
		};
	}
	existing.key = rect.key;
	existing.originX = rect.x;
	existing.width = rect.width;
	existing.baselineY = rect.y;
	existing.maxHeight = maxHeight;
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
	flake.nudgeX = 0;
	flake.nudgeY = 0;
}

function rollAppearance(rng: Rng): { kind: SpriteKind; size: number; depth: number } {
	const roll = unit(rng);
	const depthNoise = unit(rng);
	if (roll < 0.38) return { kind: 'pixel', size: 2, depth: depthNoise * 0.28 };
	if (roll < 0.68) {
		return { kind: 'cluster', size: roll < 0.52 ? 2 : 3, depth: 0.28 + depthNoise * 0.3 };
	}
	if (roll < 0.9) {
		return { kind: 'cross', size: roll < 0.8 ? 3 : 4, depth: 0.58 + depthNoise * 0.24 };
	}
	return { kind: 'crystal', size: 4, depth: 0.88 + depthNoise * 0.12 };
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

function brushSettled(world: SnowWorld, env: EnvForces, dislodged: number): number {
	if (env.pointerStrength < 0.2) return dislodged;
	dislodged = brushField(world, world.ground, env, dislodged);
	for (const surface of world.surfaces) dislodged = brushField(world, surface, env, dislodged);
	return dislodged;
}

function brushField(
	world: SnowWorld,
	field: HeightField,
	env: EnvForces,
	dislodged: number
): number {
	const col = columnIndex(field, env.pointerX);
	if (col < 0) return dislodged;
	const height = field.columns[col] ?? 0;
	const top = field.baselineY - height;
	if (env.pointerY < top - 18 || env.pointerY > field.baselineY + 6) return dislodged;
	const dir = env.pointerDirX >= 0 ? 1 : -1;
	if (Math.abs(env.pointerDirX) < 0.2) return dislodged;
	let lifted = 0;
	const radius = 2;
	for (let k = -radius; k <= radius; k++) {
		const index = col + k;
		if (index < 0 || index >= field.columns.length) continue;
		const columnHeight = field.columns[index] ?? 0;
		const take = Math.min(columnHeight, 2.4 * env.pointerStrength * (1 - Math.abs(k) * 0.28));
		if (take <= 0) continue;
		field.columns[index] = columnHeight - take;
		lifted += take;
	}
	if (lifted <= 0) return dislodged;
	if (lifted >= 3.5 && dislodged < MAX_DISLODGE_PER_STEP && unit(world.rng) < 0.4) {
		const flake = takeInactive(world);
		if (flake) {
			const carried = Math.min(4, lifted);
			armLoose(flake, world, env.pointerX, top - 2, carried);
			lifted -= carried;
			dislodged += 1;
		}
	}
	const dest = clampIndex(col + dir * 2, field.columns.length);
	const side = clampIndex(dest + dir, field.columns.length);
	if (side === dest) {
		addColumn(field, dest, lifted);
		return dislodged;
	}
	const primary = lifted * 0.7;
	addColumn(field, dest, primary);
	addColumn(field, side, lifted - primary);
	return dislodged;
}

function avalancheLoose(world: SnowWorld, field: HeightField, dislodged: number): number {
	if (dislodged >= MAX_DISLODGE_PER_STEP) return dislodged;
	const columns = field.columns;
	for (let i = 0; i < columns.length - 1 && dislodged < MAX_DISLODGE_PER_STEP; i++) {
		const diff = Math.abs((columns[i] ?? 0) - (columns[i + 1] ?? 0));
		if (diff < REPOSE_PX * 2.4) continue;
		const taller = (columns[i] ?? 0) >= (columns[i + 1] ?? 0) ? i : i + 1;
		const height = columns[taller] ?? 0;
		if (height < 8) continue;
		const take = Math.min(4, height * 0.08);
		const flake = takeInactive(world);
		if (!flake) return dislodged;
		columns[taller] = height - take;
		armLoose(flake, world, field.originX + taller * COLUMN_PX, field.baselineY - height, take);
		dislodged += 1;
	}
	return dislodged;
}

function dislodgeFromTravel(world: SnowWorld, field: HeightField, dx: number, dy: number) {
	if (Math.hypot(dx, dy) < TRAVEL_DISLODGE_PX) return;
	let released = 0;
	const columns = field.columns;
	for (let i = 0; i < columns.length && released < 2; i += 2) {
		const height = columns[i] ?? 0;
		if (height < 6) continue;
		const take = Math.min(4, height * 0.15);
		const flake = takeInactive(world);
		if (!flake) return;
		columns[i] = height - take;
		armLoose(flake, world, field.originX + i * COLUMN_PX, field.baselineY - height, take);
		released += 1;
	}
}

function armLoose(flake: Flake, world: SnowWorld, x: number, y: number, mass: number) {
	flake.active = true;
	flake.kind = 'pixel';
	flake.variant = 0;
	flake.depth = 0.82;
	flake.size = mass;
	flake.x = wrapX(x, world.width);
	flake.y = y;
	flake.speed = 72;
	flake.drift = 0;
	flake.nudgeX = 0;
	flake.nudgeY = -16;
}

function flowTowardPreference(columns: Float32Array, phase: number, trickle: number) {
	if (!(trickle > 0)) return;
	for (let i = 0; i < columns.length; i++) {
		const height = columns[i] ?? 0;
		if (height <= 8) continue;
		const pref = columnPreference(i, phase);
		let toward = 0;
		let best = pref;
		if (i > 0) {
			const left = columnPreference(i - 1, phase);
			if (left > best + 0.04) {
				best = left;
				toward = -1;
			}
		}
		if (i + 1 < columns.length) {
			const right = columnPreference(i + 1, phase);
			if (right > best + 0.04) toward = 1;
		}
		if (toward === 0) continue;
		const neighbor = i + toward;
		const move = Math.min(height - 8, trickle);
		if (move <= 0) continue;
		columns[i] = height - move;
		columns[neighbor] = (columns[neighbor] ?? 0) + move;
	}
}

function avalanche(columns: Float32Array, repose: number) {
	const gap = Math.max(4, repose) * 2.4;
	for (let i = 0; i < columns.length - 1; i++) {
		const left = columns[i] ?? 0;
		const right = columns[i + 1] ?? 0;
		const diff = left - right;
		const abs = Math.abs(diff);
		if (abs <= gap) continue;
		const transfer = Math.min((abs - gap) * 0.5, 6);
		if (diff > 0) {
			columns[i] = left - transfer;
			columns[i + 1] = right + transfer;
		} else {
			columns[i] = left + transfer;
			columns[i + 1] = right - transfer;
		}
	}
}

/**
 * Excess above a column's ceiling slides into whichever neighbor still has room.
 * Anything that cannot fit is overflow. Melting, clearing, and this overflow are
 * the only ways settled snow is destroyed.
 */
function shedToCeiling(columns: Float32Array, maxHeight: number, phase: number): number {
	let shed = 0;
	for (let pass = 0; pass < 2; pass++) {
		for (let i = 0; i < columns.length; i++) {
			const limit = columnLimit(i, phase, maxHeight);
			const value = columns[i] ?? 0;
			if (value <= limit + 0.0001) continue;
			const extra = value - limit;
			columns[i] = limit;
			const left = i - 1;
			const right = i + 1;
			const leftRoom =
				left >= 0 ? Math.max(0, columnLimit(left, phase, maxHeight) - (columns[left] ?? 0)) : 0;
			const rightRoom =
				right < columns.length
					? Math.max(0, columnLimit(right, phase, maxHeight) - (columns[right] ?? 0))
					: 0;
			const room = leftRoom + rightRoom;
			if (room <= 0.0001) {
				shed += extra;
				continue;
			}
			const toLeft = Math.min(leftRoom, extra * (leftRoom / room));
			const toRight = Math.min(rightRoom, extra - toLeft);
			if (left >= 0) columns[left] = (columns[left] ?? 0) + toLeft;
			if (right < columns.length) columns[right] = (columns[right] ?? 0) + toRight;
			shed += extra - toLeft - toRight;
		}
	}
	for (let i = 0; i < columns.length; i++) {
		const value = columns[i] ?? 0;
		if (value < 0) columns[i] = 0;
		else if (value > maxHeight) {
			shed += value - maxHeight;
			columns[i] = maxHeight;
		}
	}
	return shed;
}

function meltField(field: HeightField, amount: number) {
	if (amount <= 0) return;
	const columns = field.columns;
	for (let i = 0; i < columns.length; i++) {
		columns[i] = Math.max(0, (columns[i] ?? 0) - amount);
	}
}

function addColumn(field: HeightField, column: number, mass: number) {
	if (column < 0 || column >= field.columns.length || !(mass > 0)) return;
	field.columns[column] = (field.columns[column] ?? 0) + mass;
}

function deactivate(flake: Flake) {
	flake.active = false;
	flake.y = -1000;
	flake.speed = 0;
	flake.nudgeX = 0;
	flake.nudgeY = 0;
}

function inactiveFlake(): Flake {
	return {
		x: 0,
		y: -1000,
		size: 2,
		speed: 0,
		drift: 0,
		nudgeX: 0,
		nudgeY: 0,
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

function keyPhase(key: string): number {
	let hash = 0;
	for (let i = 0; i < key.length; i++) hash = (hash * 33 + key.charCodeAt(i)) | 0;
	return (hash >>> 0) % 17;
}

function clamp(value: number, min: number, max: number): number {
	if (value < min) return min;
	if (value > max) return max;
	return value;
}

function clampIndex(index: number, length: number): number {
	if (index < 0) return 0;
	if (index >= length) return length - 1;
	return index;
}
