import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFogField, createHeatField, stepFog, stepHeat } from '$lib/effects/atmosphere/field';
import { createGlassWorld, glassHasBody, stepGlass } from '$lib/effects/glass/simulation';
import type { EnvForces } from '$lib/effects/input/state';
import { createRainWorld, stepRain } from '$lib/effects/rain/simulation';
import { steppedHeight } from '$lib/effects/snow/render';
import {
	COLUMN_PX,
	columnPreference,
	createSnowWorld,
	depositSnow,
	DESKTOP_FLAKES,
	groundCap,
	MAX_DISLODGE_PER_STEP,
	MAX_GROUND_PX,
	MAX_RETAINED_SURFACES,
	MAX_SURFACE_PX,
	MOBILE_FLAKES,
	simulationAllowed,
	snowflakeBudget,
	stepSnow,
	surfaceCap,
	syncSurfaces,
	type Flake
} from '$lib/effects/snow/simulation';
import { snowForces } from '$lib/effects/snow/weather';

function mulberry32(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = Math.imul(state ^ (state >>> 15), state | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), state | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function mass(columns: ArrayLike<number>): number {
	let sum = 0;
	for (let i = 0; i < columns.length; i++) sum += columns[i] ?? 0;
	return sum;
}

function airborneMass(flakes: readonly Flake[]): number {
	let sum = 0;
	for (const flake of flakes) {
		if (flake.active) sum += flake.size;
	}
	return sum;
}

const still = { spawnPerSecond: 0, windX: 0, meltPerSecond: 0 };

function swipe(patch: Partial<EnvForces> = {}): EnvForces {
	return {
		pointerX: 40,
		pointerY: 40,
		pointerStrength: 1,
		pointerDirX: 1,
		pointerDirY: 0,
		scrollStrength: 0,
		brush: true,
		stillSeconds: 0,
		...patch
	};
}

describe('uneven accumulation', () => {
	it('keeps localized preference stable and shifts it when the phase moves', () => {
		expect(columnPreference(4, 0)).toBeCloseTo(columnPreference(4, 0), 8);
		expect(Math.abs(columnPreference(4, 0) - columnPreference(5, 0))).toBeLessThan(0.2);
		expect(Math.abs(columnPreference(2, 0) - columnPreference(48, 0))).toBeGreaterThan(0.05);
		expect(columnPreference(8, 1.7)).not.toBeCloseTo(columnPreference(8, 0), 2);
	});

	it('shifts fresh snow downwind without losing it, and caps ground above a decorative ledge', () => {
		const world = createSnowWorld(160, 400, () => 0);
		depositSnow(world.ground, 4, 10, 0);
		expect(world.ground.columns[4]).toBe(10);
		world.ground.columns.fill(0);
		depositSnow(world.ground, 4, 10, 140);
		expect(world.ground.columns[5] ?? 0).toBeGreaterThan(2);
		expect(mass(world.ground.columns)).toBeCloseTo(10, 4);

		expect(groundCap(800)).toBeGreaterThanOrEqual(800 * 0.15);
		expect(groundCap(800)).toBeLessThanOrEqual(800 * 0.2);
		expect(groundCap(2000)).toBeLessThanOrEqual(MAX_GROUND_PX);
		expect(groundCap(2000)).toBeGreaterThan(MAX_SURFACE_PX);
		expect(surfaceCap(320)).toBe(MAX_SURFACE_PX);
		expect(surfaceCap(40)).toBeGreaterThanOrEqual(24);
		expect(surfaceCap(40)).toBeLessThanOrEqual(MAX_SURFACE_PX);

		syncSurfaces(world, [{ key: 'ledge', x: 0, y: 180, width: 80 }]);
		const ledge = world.surfaces[0];
		if (!ledge) throw new Error('expected a ledge');
		ledge.columns.fill(90);
		world.ground.columns.fill(90);
		stepSnow(world, 0.05, still);
		for (const value of ledge.columns) expect(value).toBeLessThanOrEqual(MAX_SURFACE_PX);
		expect(Math.max(...world.ground.columns)).toBeGreaterThan(MAX_SURFACE_PX);
		for (const value of world.ground.columns)
			expect(value).toBeLessThanOrEqual(world.ground.maxHeight);
	});

	it('grows irregular banks across several minutes of heavy snow', () => {
		const world = createSnowWorld(960, 720, mulberry32(19));
		const forces = snowForces('heavy', null, false);
		const marks = [30, 60, 180, 300];
		const shots: { t: number; max: number; spread: number; mean: number }[] = [];
		let elapsed = 0;
		const started = performance.now();
		for (const mark of marks) {
			while (elapsed < mark - 0.001) {
				stepSnow(world, 0.05, forces);
				elapsed += 0.05;
			}
			let max = 0;
			let min = Number.POSITIVE_INFINITY;
			let sum = 0;
			let counted = 0;
			for (const value of world.ground.columns) {
				const height = steppedHeight(value);
				max = Math.max(max, height);
				if (height > 0) {
					min = Math.min(min, height);
					sum += height;
					counted += 1;
				}
			}
			const mean = counted > 0 ? sum / counted : 0;
			shots.push({ t: mark, max, spread: max - (Number.isFinite(min) ? min : 0), mean });
			writeDriftBmp(
				`test-results/snow-drift/${mark}s.bmp`,
				world.ground.columns,
				world.ground.maxHeight
			);
		}
		const elapsedMs = performance.now() - started;
		writeFileSync(
			'test-results/snow-drift/profile.json',
			JSON.stringify(
				{
					cap: world.ground.maxHeight,
					viewport: { width: 960, height: 720 },
					milliseconds: Math.round(elapsedMs),
					shots
				},
				null,
				2
			)
		);
		expect(elapsedMs).toBeLessThan(8000);
		expect(shots[0]?.max ?? 0).toBeGreaterThan(4);
		expect(shots[0]?.max ?? 0).toBeLessThan(world.ground.maxHeight * 0.55);
		expect(shots[1]?.max ?? 0).toBeGreaterThan(shots[0]?.max ?? 0);
		expect(shots[2]?.max ?? 0).toBeGreaterThan(shots[1]?.max ?? 0);
		expect(shots[3]?.max ?? 0).toBeGreaterThanOrEqual(shots[2]?.max ?? 0);
		expect(shots[3]?.max ?? 0).toBeLessThanOrEqual(world.ground.maxHeight);
		expect(shots[2]?.spread ?? 0).toBeGreaterThan(shots[0]?.spread ?? 0);
		expect(shots[3]?.spread ?? 0).toBeGreaterThan(12);
		expect(shots[1]?.mean ?? 0).toBeGreaterThan(shots[0]?.mean ?? 0);
		expect(shots[2]?.mean ?? 0).toBeGreaterThan(shots[1]?.mean ?? 0);
		expect(shots[3]?.mean ?? 0).toBeGreaterThan(shots[2]?.mean ?? 0);
		expect(shots[3]?.mean ?? 0).toBeLessThan(world.ground.maxHeight);
		expect(world.ground.maxHeight / 720).toBeGreaterThanOrEqual(0.15);
		expect(world.ground.maxHeight / 720).toBeLessThanOrEqual(0.2);
	});
});

describe('pointer and scroll forces on snow', () => {
	it('pushes a nearby flake and leaves a distant one on its own fall', () => {
		const world = createSnowWorld(480, 240, () => 0);
		const near = world.flakes[0];
		const far = world.flakes[1];
		if (!near || !far) throw new Error('expected flakes');
		arm(near, { x: 40, y: 40, speed: 0, drift: 0 });
		arm(far, { x: 400, y: 40, speed: 0, drift: 0 });
		stepSnow(world, 0.05, still, swipe());
		expect(near.x).toBeGreaterThan(44);
		expect(far.x).toBeCloseTo(400, 1);
		expect(near.active).toBe(true);

		const parked = near.x;
		for (let step = 0; step < 40; step++) stepSnow(world, 0.05, still);
		expect(Math.abs(near.nudgeX)).toBeLessThan(8);
		expect(near.x).toBeGreaterThan(parked - 2);
	});

	it('repels flakes to either side of a slow-moving cursor across a wider radius', () => {
		const world = createSnowWorld(640, 400, () => 0);
		const [left, right, outer, far] = world.flakes;
		if (!left || !right || !outer || !far) throw new Error('expected flakes');
		arm(left, { x: 120, y: 160 });
		arm(right, { x: 280, y: 160 });
		arm(outer, { x: 200, y: 40 });
		arm(far, { x: 500, y: 160 });

		stepSnow(
			world,
			0.05,
			still,
			swipe({ pointerX: 200, pointerY: 160, pointerStrength: 0.25 })
		);
		expect(left.x).toBeLessThan(119);
		expect(right.x).toBeGreaterThan(282);
		expect(outer.y).toBeLessThan(39);
		expect(far.x).toBeCloseTo(500, 4);
		expect(far.y).toBeCloseTo(160, 4);
	});

	it('brushes loose snow into the next mound and caps dislodged flakes', () => {
		const world = createSnowWorld(200, 500, () => 0);
		world.ground.columns.fill(12);
		const before = mass(world.ground.columns);
		const column = Math.floor(40 / COLUMN_PX);
		stepSnow(world, 0.05, still, swipe({ pointerX: 40, pointerY: 494, pointerDirX: 1 }));
		expect(world.ground.columns[column] ?? 0).toBeLessThan(12);
		expect(world.ground.columns[column + 3] ?? 0).toBeGreaterThan(12);
		expect(mass(world.ground.columns) + airborneMass(world.flakes)).toBeCloseTo(before, 3);
		expect(world.flakes.filter((flake) => flake.active).length).toBeLessThanOrEqual(
			MAX_DISLODGE_PER_STEP
		);

		const shedding = createSnowWorld(200, 500, () => 0.2);
		shedding.ground.columns.fill(12);
		const settled = mass(shedding.ground.columns);
		stepSnow(shedding, 0.05, still, swipe({ pointerX: 40, pointerY: 494 }));
		const released = shedding.flakes.filter((flake) => flake.active);
		expect(released.length).toBeGreaterThan(0);
		expect(released.length).toBeLessThanOrEqual(MAX_DISLODGE_PER_STEP);
		expect(mass(shedding.ground.columns) + airborneMass(shedding.flakes)).toBeCloseTo(settled, 3);
	});

	it('turns scroll speed into a gust and ignores brushing on a phone pointer', () => {
		const world = createSnowWorld(320, 200, () => 0);
		const flake = world.flakes[0];
		if (!flake) throw new Error('expected a flake');
		arm(flake, { x: 20, y: 20, speed: 0, drift: 0 });
		stepSnow(world, 0.05, still, swipe({ pointerStrength: 0, scrollStrength: 1, brush: false }));
		expect(flake.y).toBeGreaterThan(21);
		const gust = flake.y;

		const phone = createSnowWorld(320, 200, () => 0);
		phone.ground.columns.fill(12);
		const before = mass(phone.ground.columns);
		stepSnow(
			phone,
			0.05,
			still,
			swipe({
				pointerX: 40,
				pointerY: 190,
				pointerStrength: 1,
				scrollStrength: 0.2,
				brush: false
			})
		);
		expect(mass(phone.ground.columns)).toBeCloseTo(before, 3);
		expect(snowflakeBudget(390)).toBe(MOBILE_FLAKES);
		expect(MOBILE_FLAKES).toBeLessThan(DESKTOP_FLAKES);
		expect(gust).toBeGreaterThan(21);
	});
});

describe('surface identity', () => {
	it('restores off-screen accumulation and only sheds a bounded amount when a ledge jumps', () => {
		const world = createSnowWorld(240, 400, () => 0);
		syncSurfaces(world, [{ key: 'ledge', x: 8, y: 120, width: 80 }]);
		const field = world.surfaces[0];
		if (!field) throw new Error('expected a ledge');
		field.columns[1] = 18;
		syncSurfaces(world, [{ key: 'ledge', x: 8, y: -40, width: 80 }]);
		expect(world.surfaces).toEqual([]);
		expect(world.retained[0]?.columns[1]).toBe(18);
		syncSurfaces(world, [{ key: 'ledge', x: 16, y: 140, width: 80 }]);
		expect(world.surfaces[0]).toBe(field);
		expect(field.columns[1]).toBe(18);
		expect(field.originX).toBe(16);
		expect(field.baselineY).toBe(140);
		expect(world.retained).toEqual([]);

		field.columns.fill(22);
		const before = mass(field.columns);
		syncSurfaces(world, [{ key: 'ledge', x: 16, y: 360, width: 80 }]);
		const after = mass(field.columns) + airborneMass(world.flakes);
		expect(after).toBeCloseTo(before, 3);
		expect(mass(field.columns)).toBeGreaterThan(before * 0.75);
		expect(world.flakes.filter((flake) => flake.active).length).toBeLessThanOrEqual(2);
		expect(world.flakes.filter((flake) => flake.active).length).toBeGreaterThan(0);
	});

	it('forgets the smallest off-screen drifts once the registry is full', () => {
		const world = createSnowWorld(200, 300, () => 0);
		const rects = Array.from({ length: MAX_RETAINED_SURFACES + 6 }, (_, index) => ({
			key: `ledge-${index}`,
			x: 4,
			y: 40,
			width: 24
		}));
		syncSurfaces(world, rects);
		for (const field of world.surfaces) field.columns[0] = 6;
		syncSurfaces(
			world,
			rects.map((rect) => ({ ...rect, y: -30 }))
		);
		expect(world.surfaces).toEqual([]);
		expect(world.retained.length).toBe(MAX_RETAINED_SURFACES);
		expect(world.overflow).toBeGreaterThan(0);
	});
});

describe('other environmental effects', () => {
	it('displaces rain, clears glass, and lets fog settle', () => {
		const rain = createRainWorld(240, 200, () => 0.4);
		const drop = rain.drops[0];
		if (!drop) throw new Error('expected a drop');
		drop.active = true;
		drop.x = 40;
		drop.y = 30;
		drop.speed = 0;
		drop.drift = 0;
		drop.nudgeX = 0;
		drop.nudgeY = 0;
		stepRain(rain, 0.05, { spawnPerSecond: 0, windX: 0, dryPerSecond: 0 }, swipe());
		expect(drop.active).toBe(true);
		expect(drop.x).toBeGreaterThan(43);
		for (let step = 0; step < 50; step++) {
			stepRain(rain, 0.05, { spawnPerSecond: 0, windX: 0, dryPerSecond: 0 });
		}
		expect(Math.abs(drop.nudgeX)).toBeLessThan(8);

		const glass = createGlassWorld(200, 160, () => 0.2);
		const near = glass.droplets[0];
		const far = glass.droplets[1];
		if (!near || !far) throw new Error('expected droplets');
		near.active = true;
		near.x = 40;
		near.y = 40;
		near.r = 5.2;
		far.active = true;
		far.x = 160;
		far.y = 40;
		far.r = 3;
		const farRadius = far.r;
		stepGlass(glass, 0.05, { spawnPerSecond: 0, windX: 0 }, swipe());
		expect(near.r).toBeLessThan(5.2);
		expect(far.r).toBeGreaterThan(farRadius);
		expect(far.r).toBeLessThan(farRadius + 0.05);
		for (let step = 0; step < 8; step++) {
			stepGlass(glass, 0.05, { spawnPerSecond: 40, windX: 0 });
		}
		expect(glassHasBody(glass)).toBe(true);
		expect(glass.droplets.filter((droplet) => droplet.active).length).toBeGreaterThan(0);

		const fog = createFogField(300, 200, () => 0.4);
		const wisp = fog.wisps[0];
		if (!wisp) throw new Error('expected fog');
		wisp.x = 40;
		wisp.y = 40;
		stepFog(fog, 0.05, 300, swipe());
		expect(Math.abs(wisp.disturbX) + Math.abs(wisp.disturbY)).toBeGreaterThan(1);
		for (let step = 0; step < 80; step++) stepFog(fog, 0.05, 300);
		expect(Math.abs(wisp.disturbX)).toBeLessThan(1);
		expect(Math.abs(wisp.disturbY)).toBeLessThan(1);
	});

	it('keeps heat shimmer off the pointer and honors reduced motion', () => {
		const nudged = createHeatField(280, 180, mulberry32(4));
		const plain = createHeatField(280, 180, mulberry32(4));
		const pointer = swipe({
			pointerX: nudged.columns[0]?.x ?? 0,
			pointerY: nudged.columns[0]?.y ?? 0
		});
		stepHeat(nudged, 0.05, 280, 180, pointer);
		stepHeat(plain, 0.05, 280, 180);
		for (let i = 0; i < nudged.columns.length; i++) {
			expect(nudged.columns[i]?.x).toBeCloseTo(plain.columns[i]?.x ?? 0, 4);
		}
		expect(simulationAllowed(true, false)).toBe(false);
		expect(simulationAllowed(false, true)).toBe(false);
		expect(simulationAllowed(false, false)).toBe(true);
	});
});

function arm(flake: Flake, patch: Partial<Flake>) {
	flake.active = true;
	flake.x = 0;
	flake.y = 0;
	flake.size = 2;
	flake.speed = 0;
	flake.drift = 0;
	flake.nudgeX = 0;
	flake.nudgeY = 0;
	flake.depth = 1;
	Object.assign(flake, patch);
}

function writeDriftBmp(file: string, columns: Float32Array, cap: number) {
	const width = columns.length;
	const height = 96;
	const stride = Math.ceil((width * 3) / 4) * 4;
	const pixels = Buffer.alloc(stride * height);
	const limit = cap > 0 ? cap : 1;
	for (let x = 0; x < width; x++) {
		const snowHeight = Math.max(
			0,
			Math.min(height - 1, Math.round(((columns[x] ?? 0) / limit) * (height - 8)))
		);
		for (let y = 0; y < height; y++) {
			const offset = y * stride + x * 3;
			const snow = y < snowHeight;
			const crest = snow && y > snowHeight - 4;
			pixels[offset] = snow ? (crest ? 255 : 150) : 16;
			pixels[offset + 1] = snow ? (crest ? 248 : 176) : 20;
			pixels[offset + 2] = snow ? (crest ? 255 : 198) : 28;
		}
	}
	const header = Buffer.alloc(54);
	header.write('BM', 0);
	header.writeUInt32LE(54 + pixels.length, 2);
	header.writeUInt32LE(54, 10);
	header.writeUInt32LE(40, 14);
	header.writeInt32LE(width, 18);
	header.writeInt32LE(height, 22);
	header.writeUInt16LE(1, 26);
	header.writeUInt16LE(24, 28);
	header.writeUInt32LE(pixels.length, 34);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, Buffer.concat([header, pixels]));
}
