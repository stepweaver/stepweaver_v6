import { describe, expect, it, beforeEach } from 'vitest';
import { clearWeatherCache, lookupWeather } from '$lib/server/weather/lookup';
import { dispatchCommand } from '$lib/terminal/commands';
import { performEffect } from '$lib/terminal/effects';
import { createSession, replaceInput, submitLine } from '$lib/terminal/session';
import { isLightAppearance } from '$lib/theme/themes';
import {
	canvasScale,
	snowCanvasSize,
	snowCap,
	snowPalette,
	snowTint,
	spriteMask,
	steppedHeight
} from './render';
import {
	applySnowAction,
	hideSnow,
	pauseSnow,
	readSnowSession,
	rememberSnowWeather,
	resetSnowSession,
	resumeSnow
} from './session';
import {
	COLUMN_PX,
	consumeSnowClear,
	createSnowWorld,
	DESKTOP_FLAKES,
	MAX_GROUND_PX,
	MAX_SURFACE_PX,
	MOBILE_FLAKES,
	relaxHeight,
	REPOSE_PX,
	simulationAllowed,
	snowflakeBudget,
	snowHasBody,
	stepSnow,
	surfaceIntersectsViewport,
	syncSurfaces,
	syncViewport,
	wrapX,
	type Flake
} from './simulation';
import { createSurfaceCache } from './surfaces';
import type { SnowWeather } from './types';
import {
	MOBILE_SPAWN_SCALE,
	SNOW_SPAWN_PER_SECOND,
	snowForces,
	snowMotionLabel,
	snowStatusReport,
	snowWeatherFromReport,
	windDrift
} from './weather';

function mulberry32(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = Math.imul(state ^ (state >>> 15), state | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), state | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function arm(flake: Flake, patch: Partial<Flake>) {
	flake.active = true;
	flake.x = 0;
	flake.y = 0;
	flake.size = 2;
	flake.speed = 0;
	flake.drift = 0;
	flake.depth = 1;
	Object.assign(flake, patch);
}

const still = { spawnPerSecond: 0, windX: 0, meltPerSecond: 0 };

describe('snow accumulation', () => {
	it('adds a landed flake to its column and spreads a pile into neighboring columns', () => {
		const world = createSnowWorld(80, 40, () => 0);
		const flake = world.flakes[0];
		if (!flake) throw new Error('expected a flake');
		arm(flake, { x: 10, y: 10, speed: 800, size: 2 });
		stepSnow(world, 1, still);
		expect(flake.active).toBe(false);
		const column = Math.floor(10 / COLUMN_PX);
		expect(world.ground.columns[column]).toBe(2);
		expect([...world.ground.columns].reduce((sum, value) => sum + value, 0)).toBeCloseTo(2, 4);

		const pile = new Float32Array([0, 0, 18, 0, 0]);
		for (let pass = 0; pass < 12; pass++) relaxHeight(pile, 40, REPOSE_PX);
		const mass = [...pile].reduce((sum, value) => sum + value, 0);
		expect(mass).toBeCloseTo(18, 4);
		expect(pile[2]).toBeLessThan(18);
		expect(pile[1]).toBeGreaterThan(0);
		expect(pile[3]).toBeGreaterThan(0);
		for (let i = 0; i < pile.length - 1; i++) {
			expect(Math.abs((pile[i] ?? 0) - (pile[i + 1] ?? 0))).toBeLessThanOrEqual(REPOSE_PX + 0.02);
		}
	});

	it('caps every column so a drift cannot keep growing', () => {
		const world = createSnowWorld(32, 20, () => 0);
		for (let drop = 0; drop < 30; drop++) {
			const column = world.ground.columns[1] ?? 0;
			world.ground.columns[1] = column + 5;
			relaxHeight(world.ground.columns, world.ground.maxHeight, REPOSE_PX);
		}
		for (const value of world.ground.columns) expect(value).toBeLessThanOrEqual(MAX_GROUND_PX);
		expect(world.ground.columns[0]).toBeGreaterThan(0);
		expect(world.ground.columns[2]).toBeGreaterThan(0);
	});

	it('melts accumulated snow only while the melt rate is above zero', () => {
		const world = createSnowWorld(40, 30, () => 0);
		world.ground.columns[0] = 4;
		const mass = () => [...world.ground.columns].reduce((sum, value) => sum + value, 0);
		for (let step = 0; step < 5; step++) stepSnow(world, 0.05, still);
		expect(mass()).toBeCloseTo(4, 4);
		for (let step = 0; step < 50; step++) {
			stepSnow(world, 0.05, { spawnPerSecond: 0, windX: 0, meltPerSecond: 2 });
		}
		expect(mass()).toBe(0);
	});

	it('lands on a marked surface and lets a flake past that surface reach the ground', () => {
		const world = createSnowWorld(80, 24, () => 0);
		syncSurfaces(world, [{ key: 'ledge', x: 0, y: 15, width: 20 }]);
		const onLedge = world.flakes[0];
		const pastLedge = world.flakes[1];
		if (!onLedge || !pastLedge) throw new Error('expected flakes');
		arm(onLedge, { x: 10, y: 5, speed: 400, size: 2 });
		arm(pastLedge, { x: 40, y: 5, speed: 400, size: 2 });
		stepSnow(world, 1, still);
		const ledge = world.surfaces[0];
		expect(ledge?.key).toBe('ledge');
		expect(ledge?.columns[Math.floor(10 / COLUMN_PX)]).toBe(2);
		expect(world.ground.columns[Math.floor(10 / COLUMN_PX)]).toBe(0);
		expect(world.ground.columns[Math.floor(40 / COLUMN_PX)]).toBe(2);
		expect(onLedge.active).toBe(false);
		expect(pastLedge.active).toBe(false);

		const below = createSnowWorld(80, 24, () => 0);
		syncSurfaces(below, [{ key: 'ledge', x: 0, y: 15, width: 80 }]);
		const under = below.flakes[0];
		if (!under) throw new Error('expected a flake');
		arm(under, { x: 8, y: 18, speed: 400, size: 2 });
		stepSnow(below, 1, still);
		expect(below.surfaces[0]?.columns[Math.floor(8 / COLUMN_PX)]).toBe(0);
		expect(below.ground.columns[Math.floor(8 / COLUMN_PX)]).toBe(2);

		const full = createSnowWorld(80, 40, () => 0);
		syncSurfaces(full, [{ key: 'ledge', x: 0, y: 16, width: 80 }]);
		const capped = full.surfaces[0];
		const overflow = full.flakes[0];
		if (!capped || !overflow) throw new Error('expected a capped ledge');
		capped.columns.fill(MAX_SURFACE_PX);
		arm(overflow, { x: 12, y: 4, speed: 900, size: 2 });
		stepSnow(full, 1, still);
		expect(capped.columns[Math.floor(12 / COLUMN_PX)]).toBe(MAX_SURFACE_PX);
		expect(full.ground.columns[Math.floor(12 / COLUMN_PX)]).toBe(2);
		expect(overflow.active).toBe(false);
	});

	it('keeps the same flake objects and refuses to grow the pool', () => {
		const world = createSnowWorld(120, 80, mulberry32(2));
		const pool = world.flakes;
		const first = pool[0];
		stepSnow(world, 1, { spawnPerSecond: 10_000, windX: 0, meltPerSecond: 0 });
		const active = world.flakes.filter((flake) => flake.active);
		expect(world.flakes).toBe(pool);
		expect(world.flakes.length).toBe(MOBILE_FLAKES);
		expect(active.length).toBe(MOBILE_FLAKES);
		expect(world.flakes[0]).toBe(first);
		expect(new Set(active.map((flake) => flake.size)).size).toBeGreaterThan(1);
		expect(new Set(active.map((flake) => flake.kind)).size).toBeGreaterThan(1);
		expect(active.every((flake) => flake.size >= 2 && flake.size <= 6)).toBe(true);
		expect(active.filter((flake) => flake.kind === 'crystal').length).toBeLessThan(
			active.length * 0.2
		);
		expect(new Set(active.map((flake) => flake.speed)).size).toBeGreaterThan(1);
		expect(new Set(active.map((flake) => flake.drift)).size).toBeGreaterThan(1);

		for (let step = 0; step < 250; step++) stepSnow(world, 0.05, still);
		expect(world.flakes.every((flake) => !flake.active)).toBe(true);
		expect(snowHasBody(world)).toBe(true);
		stepSnow(world, 1, { spawnPerSecond: 10_000, windX: 0, meltPerSecond: 0 });
		expect(world.flakes.filter((flake) => flake.active).length).toBe(MOBILE_FLAKES);
		expect(world.flakes.length).toBe(MOBILE_FLAKES);
		expect(world.flakes[0]).toBe(first);
	});

	it('wraps horizontal motion and keeps a surface drift when that surface moves', () => {
		expect(wrapX(-3, 80)).toBe(77);
		const world = createSnowWorld(80, 40, () => 0);
		const flake = world.flakes[0];
		if (!flake) throw new Error('expected a flake');
		arm(flake, { x: 78, y: 0, speed: 0 });
		stepSnow(world, 0.05, { spawnPerSecond: 0, windX: 100, meltPerSecond: 0 });
		expect(flake.x).toBeCloseTo(3, 4);
		expect(flake.active).toBe(true);

		syncSurfaces(world, [{ key: 'ledge', x: 0, y: 10, width: 40 }]);
		const field = world.surfaces[0];
		if (!field) throw new Error('expected a surface');
		field.columns[0] = 4;
		syncSurfaces(world, [{ key: 'ledge', x: 12, y: 18, width: 40 }]);
		expect(world.surfaces[0]).toBe(field);
		expect(field.originX).toBe(12);
		expect(field.baselineY).toBe(18);
		expect(field.columns[0]).toBe(4);

		world.ground.columns[0] = 6;
		syncViewport(world, 800, 50);
		expect(world.ground.baselineY).toBe(50);
		expect(world.flakes.length).toBe(DESKTOP_FLAKES);
		expect(world.ground.columns[0]).toBeGreaterThan(0);
	});

	it('clears accumulation when the clear generation changes and leaves it otherwise', () => {
		const world = createSnowWorld(40, 20, () => 0);
		const flake = world.flakes[0];
		if (!flake) throw new Error('expected a flake');
		arm(flake, { x: 4, y: 4, speed: 0 });
		world.ground.columns[0] = 5;
		let seen = consumeSnowClear(world, 0, 0);
		expect(seen).toBe(0);
		expect(world.ground.columns[0]).toBe(5);
		expect(flake.active).toBe(true);
		seen = consumeSnowClear(world, seen, 1);
		expect(seen).toBe(1);
		expect(world.ground.columns[0]).toBe(0);
		expect(flake.active).toBe(false);
		expect(snowHasBody(world)).toBe(false);
	});
});

describe('snow presentation limits', () => {
	it('bounds the flake budget, the canvas scale, and motion', () => {
		expect(snowflakeBudget(767)).toBe(MOBILE_FLAKES);
		expect(snowflakeBudget(768)).toBe(DESKTOP_FLAKES);
		expect(MOBILE_FLAKES).toBeLessThan(DESKTOP_FLAKES);
		expect(canvasScale(3)).toBe(1);
		expect(canvasScale(1)).toBe(1);
		expect(canvasScale(0)).toBe(1);
		expect(canvasScale(Number.NaN)).toBe(1);
		expect(snowCanvasSize(100, 50, 3)).toEqual({ width: 100, height: 50, scale: 1 });
		expect(snowCanvasSize(100.2, 40, 1)).toEqual({ width: 100, height: 40, scale: 1 });
		expect(simulationAllowed(false, false)).toBe(true);
		expect(simulationAllowed(true, false)).toBe(false);
		expect(simulationAllowed(false, true)).toBe(false);
		expect(steppedHeight(0)).toBe(0);
		expect(steppedHeight(3.9)).toBe(0);
		expect(steppedHeight(4)).toBe(4);
		expect(steppedHeight(7)).toBe(4);
		expect(steppedHeight(8)).toBe(8);
	});

	it('paints flakes with a winter palette instead of the circuit sprite color', () => {
		const dark = snowPalette('dark');
		const light = snowPalette('light');
		expect(snowTint('dark')).toEqual(dark.highlight);
		expect(snowTint('light')).toEqual(light.highlight);
		expect(isLightAppearance('light')).toBe(true);
		expect(dark.highlight.b).toBeGreaterThan(dark.highlight.r - 20);
		expect(light.shadow.b).toBeGreaterThan(light.shadow.r);
		expect(light.shadow.r).toBeLessThan(80);
		expect(dark.highlight).not.toEqual(light.shadow);
		const pixel = spriteMask('pixel', 0);
		const cross = spriteMask('cross', 0);
		const crystal = spriteMask('crystal', 0);
		expect(pixel.flat().filter(Boolean)).toEqual([1]);
		expect(cross[0]).toEqual([0, 1, 0]);
		expect(cross[1]).toEqual([1, 1, 1]);
		expect(crystal.flat().filter(Boolean).length).toBeGreaterThan(4);
		expect(snowCap(2).raise).toBeGreaterThan(0);
	});
});

describe('snow commands', () => {
	beforeEach(() => {
		resetSnowSession();
	});

	it('registers light, heavy, off, clear, auto, and a moderate default', () => {
		expect(dispatchCommand('snow').effect).toEqual({ type: 'snow', action: 'moderate' });
		expect(dispatchCommand('snow').lines[0]?.content).toBe('snow: moderate');
		expect(dispatchCommand('SNOW light').effect).toEqual({ type: 'snow', action: 'light' });
		expect(dispatchCommand('snow heavy').lines.map((entry) => entry.content)).toEqual([
			'snow: heavy'
		]);
		expect(dispatchCommand('snow off').effect).toEqual({ type: 'snow', action: 'off' });
		expect(dispatchCommand('snow clear').effect).toEqual({ type: 'snow', action: 'clear' });
		expect(dispatchCommand('snow clear').lines[0]?.content).toBe('snow: cleared');
		expect(dispatchCommand('snow auto').lines.map((entry) => entry.content)).toEqual([
			'snow: auto',
			'  weather unavailable'
		]);
		const unknown = dispatchCommand('snow blizzard');
		expect(unknown.effect).toBeUndefined();
		expect(unknown.lines[0]?.content).toBe('Usage: snow [light|heavy|off|clear|auto|status]');
		expect(dispatchCommand('snow light extra').effect).toBeUndefined();
		const help = dispatchCommand('help')
			.lines.map((entry) => entry.content)
			.join('\n');
		expect(help).toContain(
			'snow [light|heavy|off|clear|auto|status]: Settle pixel snow on the glass'
		);
		expect(dispatchCommand('snow status').effect).toBeUndefined();
		expect(dispatchCommand('snow status').lines.map((entry) => entry.content)).toEqual(
			snowStatusReport(readSnowSession(), snowMotionLabel(false, false)).map(
				(entry) => entry.content
			)
		);
	});

	it('hands the snow effect to the terminal session and applies it without another request', async () => {
		let session = createSession();
		session = submitLine(replaceInput(session, 'snow heavy'));
		expect(session.effect).toEqual({ type: 'snow', action: 'heavy' });
		expect(session.lines.map((entry) => entry.content).join('\n')).toContain('snow: heavy');

		await performEffect({ type: 'snow', action: 'light' });
		expect(readSnowSession().mode).toBe('light');
		await performEffect({ type: 'snow', action: 'clear' });
		expect(readSnowSession().mode).toBe('light');
		expect(readSnowSession().clearGeneration).toBe(1);
		await performEffect({ type: 'snow', action: 'off' });
		expect(readSnowSession().mode).toBe('off');
		expect(readSnowSession().clearGeneration).toBe(1);
		applySnowAction('auto');
		expect(readSnowSession().mode).toBe('auto');
	});
});

describe('snow weather', () => {
	beforeEach(() => {
		resetSnowSession();
		clearWeatherCache();
	});

	const snowy: SnowWeather = { condition: 'heavy snow', tempF: 18, windMph: 10, windDeg: 270 };

	it('changes intensity, wind, and melting as the reading changes, and idles when it is missing', () => {
		expect(snowForces('auto', null, false)).toEqual({
			spawnPerSecond: 0,
			windX: 0,
			meltPerSecond: 0
		});
		expect(snowForces('moderate', null, false).spawnPerSecond).toBeGreaterThan(0);
		expect(snowForces('moderate', null, false).windX).toBe(0);
		expect(snowForces('moderate', null, true).spawnPerSecond).toBeLessThan(
			snowForces('moderate', null, false).spawnPerSecond
		);
		expect(snowForces('off', snowy, false)).toEqual({
			spawnPerSecond: 0,
			windX: 0,
			meltPerSecond: 0
		});
		expect(snowForces('light', null, false).spawnPerSecond).toBe(SNOW_SPAWN_PER_SECOND.light);
		expect(snowForces('moderate', null, false).spawnPerSecond).toBe(SNOW_SPAWN_PER_SECOND.moderate);
		expect(snowForces('heavy', null, false).spawnPerSecond).toBe(SNOW_SPAWN_PER_SECOND.heavy);
		expect(snowForces('heavy', null, true).spawnPerSecond).toBeCloseTo(
			SNOW_SPAWN_PER_SECOND.heavy * MOBILE_SPAWN_SCALE,
			5
		);
		const manualWinter = snowForces(
			'heavy',
			{ condition: 'clear sky', tempF: 74, windMph: 18, windDeg: 270 },
			false
		);
		expect(manualWinter).toEqual({
			spawnPerSecond: SNOW_SPAWN_PER_SECOND.heavy,
			windX: 0,
			meltPerSecond: 0
		});

		rememberSnowWeather(snowy);
		const falling = snowForces(readSnowSession().mode, readSnowSession().weather, false);
		expect(falling.spawnPerSecond).toBe(snowForces('heavy', snowy, false).spawnPerSecond);
		expect(falling.windX).toBeGreaterThan(0);
		expect(falling.meltPerSecond).toBe(0);

		rememberSnowWeather({ condition: 'clear sky', tempF: 70, windMph: 8, windDeg: null });
		const warm = snowForces('auto', readSnowSession().weather, false);
		expect(warm.spawnPerSecond).toBe(0);
		expect(warm.meltPerSecond).toBeGreaterThan(0);
		expect(warm.windX).toBe(0);

		rememberSnowWeather({ condition: 'light snow', tempF: 33, windMph: 4, windDeg: 90 });
		const wet = snowForces('auto', readSnowSession().weather, false);
		expect(wet.spawnPerSecond).toBeGreaterThan(0);
		expect(wet.spawnPerSecond).toBeLessThan(falling.spawnPerSecond);
		expect(wet.windX).toBeLessThan(0);
		expect(wet.meltPerSecond).toBeGreaterThan(0);

		expect(windDrift({ ...snowy, windDeg: 0 })).toBeCloseTo(0, 5);
		expect(windDrift({ ...snowy, windDeg: 180 })).toBeCloseTo(0, 5);
		expect(windDrift({ ...snowy, windDeg: null })).toBe(0);
		expect(windDrift({ ...snowy, windMph: null })).toBe(0);
		expect(windDrift(null)).toBe(0);

		rememberSnowWeather(null);
		expect(snowForces('auto', readSnowSession().weather, false)).toEqual({
			spawnPerSecond: 0,
			windX: 0,
			meltPerSecond: 0
		});
		expect(dispatchCommand('snow auto').lines.map((entry) => entry.content)).toEqual([
			'snow: auto',
			'  weather unavailable'
		]);
	});

	it('keeps a failed lookup from erasing the last reading and reads direction from that same response', async () => {
		rememberSnowWeather({ condition: 'snow', tempF: 20, windMph: 5, windDeg: 270 });
		const failed = await performEffect(
			{ type: 'weather', query: 'Atlantis', forecast: false },
			async () => Response.json({ error: 'Location not found.' }, { status: 404 })
		);
		expect(failed.lines.some((entry) => entry.variant === 'error')).toBe(true);
		expect(readSnowSession().weather?.condition).toBe('snow');

		let calls = 0;
		const result = await lookupWeather({
			apiKey: 'key',
			lat: '41.68',
			lon: '-86.25',
			now: 90_000,
			fetch: async (url) => {
				calls += 1;
				expect(String(url)).toContain('/data/2.5/weather');
				expect(String(url)).not.toContain('/forecast');
				return Response.json({
					name: 'South Bend',
					timezone: 0,
					weather: [{ description: 'heavy snow' }],
					main: { temp: 21.4 },
					wind: { speed: 12.2, deg: 270 }
				});
			}
		});
		expect(calls).toBe(1);
		if (!result.ok || !('report' in result)) throw new Error('expected a report');
		expect(result.report.windDeg).toBe(270);
		expect(result.report.windMph).toBe(12);
		expect(result.report.tempF).toBe(21);
		const weather = snowWeatherFromReport(result.report);
		const forces = snowForces('auto', weather, false);
		expect(forces.spawnPerSecond).toBe(snowForces('heavy', weather, false).spawnPerSecond);
		expect(forces.windX).toBeGreaterThan(0);
		expect(forces.meltPerSecond).toBe(0);

		const wide = await lookupWeather({
			apiKey: 'key',
			lat: '12',
			lon: '34',
			now: 91_000,
			fetch: async () =>
				Response.json({
					name: 'Wide',
					timezone: 0,
					weather: [{ description: 'snow' }],
					main: { temp: 30 },
					wind: { speed: 4, deg: 400 }
				})
		});
		if (!wide.ok || !('report' in wide)) throw new Error('expected a report');
		expect(wide.report.windDeg).toBeNull();
		expect(windDrift(snowWeatherFromReport(wide.report))).toBe(0);

		const saved = await performEffect(
			{ type: 'weather', query: 'South Bend', forecast: false },
			async () =>
				Response.json({
					location: 'South Bend, US',
					condition: 'light snow',
					tempF: 28,
					tempC: -2,
					humidity: 80,
					windMph: 10,
					windDeg: 90,
					timezoneOffsetSeconds: 0,
					forecast: []
				})
		);
		expect(saved.lines.map((entry) => entry.content).join('\n')).toContain('light snow');
		expect(readSnowSession().weather).toMatchObject({
			condition: 'light snow',
			tempF: 28,
			windMph: 10,
			windDeg: 90
		});
		const driven = snowForces('auto', readSnowSession().weather, false);
		expect(driven.spawnPerSecond).toBeGreaterThan(0);
		expect(driven.windX).toBeLessThan(0);
		expect(driven.meltPerSecond).toBe(0);
		const reported = dispatchCommand('snow auto').lines.map((entry) => entry.content);
		expect(reported).toEqual(['snow: auto', '  light snow, 28°F, wind 90°']);
	});
});

describe('snow budgets, collision, and controls', () => {
	beforeEach(() => {
		resetSnowSession();
	});

	it('keeps heavy visibly denser than moderate without filling the desktop cap', () => {
		function airborne(mode: 'light' | 'moderate' | 'heavy', width: number) {
			const world = createSnowWorld(width, 800, mulberry32(11));
			const forces = snowForces(mode, null, width < 768);
			for (let step = 0; step < 120; step++) stepSnow(world, 0.05, forces);
			return world.flakes.filter((flake) => flake.active).length;
		}
		const light = airborne('light', 1280);
		const moderate = airborne('moderate', 1280);
		const heavy = airborne('heavy', 1280);
		expect(light).toBeGreaterThan(10);
		expect(moderate).toBeGreaterThan(light * 1.5);
		expect(heavy).toBeGreaterThan(moderate * 1.4);
		expect(heavy).toBeLessThan(DESKTOP_FLAKES);
		expect(airborne('heavy', 390)).toBeLessThan(MOBILE_FLAKES);
		expect(airborne('heavy', 390)).toBeGreaterThan(airborne('moderate', 390));
	});

	it('builds a visible ground bank during the first minute of heavy snow', () => {
		const world = createSnowWorld(960, 720, mulberry32(19));
		const forces = snowForces('heavy', null, false);
		for (let step = 0; step < 900; step++) stepSnow(world, 0.05, forces);
		const visible = [...world.ground.columns].filter((value) => steppedHeight(value) >= 4);
		expect(visible.length).toBeGreaterThan(8);
		for (const value of world.ground.columns) expect(value).toBeLessThanOrEqual(MAX_GROUND_PX);
	});

	it('ignores the partial column past a ledge and prefers the upper of two overlapping ledges', () => {
		const partial = createSnowWorld(80, 40, () => 0);
		syncSurfaces(partial, [{ key: 'ledge', x: 0, y: 16, width: 10 }]);
		const inside = partial.flakes[0];
		const outside = partial.flakes[1];
		if (!inside || !outside) throw new Error('expected flakes');
		arm(inside, { x: 9.5, y: 2, speed: 400, size: 2 });
		arm(outside, { x: 10, y: 2, speed: 900, size: 2 });
		stepSnow(partial, 1, still);
		expect(partial.surfaces[0]?.columns.some((value) => value > 0)).toBe(true);
		expect(partial.ground.columns[Math.floor(10 / COLUMN_PX)]).toBe(2);

		const stacked = createSnowWorld(80, 48, () => 0);
		syncSurfaces(stacked, [
			{ key: 'low', x: 0, y: 30, width: 40 },
			{ key: 'high', x: 0, y: 12, width: 40 }
		]);
		const flake = stacked.flakes[0];
		if (!flake) throw new Error('expected a flake');
		arm(flake, { x: 8, y: 0, speed: 800, size: 2 });
		stepSnow(stacked, 1, still);
		const high = stacked.surfaces.find((field) => field.key === 'high');
		const low = stacked.surfaces.find((field) => field.key === 'low');
		expect(high?.columns[Math.floor(8 / COLUMN_PX)]).toBe(2);
		expect(low?.columns[Math.floor(8 / COLUMN_PX)]).toBe(0);
		expect(stacked.ground.columns[Math.floor(8 / COLUMN_PX)]).toBe(0);

		const offscreen = createSnowWorld(80, 40, () => 0);
		expect(surfaceIntersectsViewport(offscreen, { x: 0, y: -8, width: 40 })).toBe(false);
		syncSurfaces(offscreen, [{ key: 'above', x: 0, y: -8, width: 40 }]);
		expect(offscreen.surfaces).toEqual([]);
	});

	it('measures surfaces again only after an invalidation', () => {
		const cache = createSurfaceCache();
		let calls = 0;
		const measure = () => {
			calls += 1;
			return [{ key: 'ledge', x: 4, y: 8, width: 20 }];
		};
		expect(cache.read(measure)[0]).toMatchObject({ key: 'ledge', x: 4 });
		expect(cache.read(measure)[0]?.x).toBe(4);
		expect(calls).toBe(1);
		cache.invalidate();
		expect(cache.isDirty()).toBe(true);
		expect(cache.read(measure)).toHaveLength(1);
		expect(calls).toBe(2);
	});

	it('pauses falling snow, hides settled snow, and resumes the previous mode', () => {
		applySnowAction('heavy');
		pauseSnow();
		expect(readSnowSession().mode).toBe('off');
		expect(readSnowSession().clearGeneration).toBe(0);
		resumeSnow();
		expect(readSnowSession().mode).toBe('heavy');
		const world = createSnowWorld(40, 20, () => 0);
		world.ground.columns[0] = 8;
		hideSnow();
		expect(readSnowSession().mode).toBe('off');
		expect(consumeSnowClear(world, 0, readSnowSession().clearGeneration)).toBe(1);
		expect(world.ground.columns[0]).toBe(0);
		resumeSnow();
		expect(readSnowSession().mode).toBe('heavy');
		expect(snowMotionLabel(true, false)).toBe('reduced');
		expect(snowMotionLabel(false, true)).toBe('paused');
		expect(snowMotionLabel(false, false)).toBe('running');
	});
});
