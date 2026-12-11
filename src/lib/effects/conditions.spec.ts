import { beforeEach, describe, expect, it } from 'vitest';
import { dispatchCommand } from '$lib/terminal/commands';
import { performEffect } from '$lib/terminal/effects';
import {
	boltAlpha,
	BOLT_DURATION_MS,
	BOLT_MIN_GAP_MS,
	createStormClock,
	stepStorm
} from '$lib/effects/atmosphere/field';
import { resolveChannels } from '$lib/effects/conditions';
import { readManual } from '$lib/effects/manual';
import { observationIsFresh, rememberObservation } from '$lib/effects/observation';
import {
	createRainWorld,
	rainHasBody,
	stepRain,
	syncRainSurfaces
} from '$lib/effects/rain/simulation';
import {
	createGlassWorld,
	glassHasBody,
	stepGlass,
	type Droplet
} from '$lib/effects/glass/simulation';
import { readSnowSession, resetSnowSession } from '$lib/effects/snow/session';
import { WEATHER_PRESETS } from '$lib/server/weather/fixture';
import { approachBlend, createBlend } from '$lib/effects/transition';
import type { SnowWeather } from '$lib/effects/snow/types';

function weather(preset: keyof typeof WEATHER_PRESETS): SnowWeather {
	const sample = WEATHER_PRESETS[preset];
	return {
		condition: sample.condition,
		tempF: sample.tempF,
		windMph: sample.windMph,
		windDeg: sample.windDeg,
		humidity: sample.humidity
	};
}

describe('environmental scenes', () => {
	beforeEach(() => {
		resetSnowSession();
	});

	it('maps synthetic Granger fixtures onto rain, snow, heat, fog, mist, and storms', () => {
		const scene = (preset: keyof typeof WEATHER_PRESETS) =>
			resolveChannels({
				manual: { kind: 'auto' },
				glass: false,
				weather: weather(preset),
				fresh: true,
				mobile: false
			}).scene;
		expect(scene('clear')).toBe('clear');
		expect(scene('snow-light')).toBe('snow');
		expect(scene('snow')).toBe('snow');
		expect(scene('snow-heavy')).toBe('snow');
		expect(scene('blizzard')).toBe('blizzard');
		expect(scene('rain-light')).toBe('rain');
		expect(scene('rain')).toBe('rain');
		expect(scene('rain-heavy')).toBe('rain');
		expect(scene('storm')).toBe('storm');
		expect(scene('fog')).toBe('fog');
		expect(scene('mist')).toBe('mist');
		expect(scene('heat')).toBe('heat');

		const rain = resolveChannels({
			manual: { kind: 'auto' },
			glass: false,
			weather: weather('rain-heavy'),
			fresh: true,
			mobile: false
		});
		const light = resolveChannels({
			manual: { kind: 'auto' },
			glass: false,
			weather: weather('rain-light'),
			fresh: true,
			mobile: false
		});
		expect(rain.rainSpawn).toBeGreaterThan(light.rainSpawn);
		expect(rain.intensity).toBe('heavy');
		expect(light.intensity).toBe('light');
	});

	it('keeps a manual scene independent of Granger and fades residuals instead of erasing them', () => {
		const snowy = weather('snow-heavy');
		const manual = resolveChannels({
			manual: { kind: 'rain', intensity: 'light' },
			glass: false,
			weather: snowy,
			fresh: true,
			mobile: false
		});
		expect(manual.scene).toBe('rain');
		expect(manual.snow).toBe(0);
		expect(manual.rainSpawn).toBeGreaterThan(0);
		expect(manual.snowForces.meltPerSecond).toBeGreaterThan(0);

		const stale = resolveChannels({
			manual: { kind: 'auto' },
			glass: false,
			weather: snowy,
			fresh: false,
			mobile: false
		});
		expect(stale.scene).toBe('clear');
		expect(stale.snowForces.spawnPerSecond).toBe(0);
		expect(stale.snowForces.meltPerSecond).toBeGreaterThan(0);
		expect(stale.dryPerSecond).toBeGreaterThan(0);

		const blend = createBlend();
		approachBlend(blend, { snow: 0, rain: 1, heat: 0, fog: 0, storm: 0, glass: 0 }, 0.1);
		expect(blend.rain).toBeGreaterThan(0);
		expect(blend.rain).toBeLessThan(0.2);
		for (let step = 0; step < 80; step++) {
			approachBlend(blend, { snow: 0, rain: 1, heat: 0, fog: 0, storm: 0, glass: 0 }, 0.2);
		}
		expect(blend.rain).toBe(1);
	});

	it('lands rain on a ledge, splashes, wets the surface, and dries it gradually', () => {
		const world = createRainWorld(80, 40, () => 0.2);
		syncRainSurfaces(world, [{ key: 'ledge', x: 0, y: 16, width: 40 }]);
		const drop = world.drops[0];
		if (!drop) throw new Error('expected a drop');
		drop.active = true;
		drop.x = 10;
		drop.y = 12;
		drop.speed = 200;
		drop.length = 4;
		drop.depth = 1;
		const pool = world.drops;
		stepRain(world, 0.05, { spawnPerSecond: 0, windX: 12, dryPerSecond: 0 });
		expect(world.drops).toBe(pool);
		expect(drop.active).toBe(false);
		const ledge = world.surfaces[0];
		const column = Math.floor(10 / 4);
		expect(ledge?.columns[column] ?? 0).toBeGreaterThan(0);
		expect(world.ground.columns[column] ?? 0).toBe(0);
		expect(world.splashes.some((splash) => splash.active)).toBe(true);

		const wet = ledge?.columns[column] ?? 0;
		stepRain(world, 0.05, { spawnPerSecond: 0, windX: 0, dryPerSecond: 0.4 });
		expect(ledge?.columns[column] ?? 0).toBeLessThan(wet);
		expect(ledge?.columns[column] ?? 0).toBeGreaterThan(0);
		for (let step = 0; step < 40; step++) {
			stepRain(world, 0.05, { spawnPerSecond: 0, windX: 0, dryPerSecond: 2 });
		}
		expect(ledge?.columns[column] ?? 0).toBe(0);
		expect(rainHasBody(world)).toBe(false);
		expect(world.drops.length).toBeLessThanOrEqual(80);
	});

	it('merges nearby glass droplets and keeps a fixed pool', () => {
		const world = createGlassWorld(120, 80, () => 0.4);
		const left = world.droplets[0];
		const right = world.droplets[1];
		if (!left || !right) throw new Error('expected droplets');
		const arm = (droplet: Droplet) => {
			droplet.active = true;
			droplet.x = 40;
			droplet.y = 30;
			droplet.r = 3;
		};
		arm(left);
		arm(right);
		const before = world.droplets.length;
		stepGlass(world, 0.05, { spawnPerSecond: 0, windX: 0 });
		const active = world.droplets.filter((droplet) => droplet.active);
		expect(active.length).toBe(1);
		expect(active[0]?.r ?? 0).toBeGreaterThan(3);
		expect(world.droplets.length).toBe(before);
		expect(glassHasBody(world)).toBe(true);
	});

	it('brightens a storm slowly and waits before the next bolt', () => {
		let peak = 0;
		let previous = 0;
		for (let elapsed = 0; elapsed < BOLT_DURATION_MS; elapsed += 16) {
			const alpha = boltAlpha(elapsed);
			expect(Math.abs(alpha - previous)).toBeLessThan(0.02);
			peak = Math.max(peak, alpha);
			previous = alpha;
		}
		expect(peak).toBeGreaterThan(0.1);
		expect(peak).toBeLessThanOrEqual(0.15);
		expect(boltAlpha(BOLT_DURATION_MS + 10)).toBe(0);

		const clock = createStormClock(0, () => 0);
		expect(clock.nextAt).toBeGreaterThanOrEqual(900);
		stepStorm(clock, clock.nextAt, true, () => 0);
		expect(clock.startedAt).toBe(clock.nextAt);
		const endedAt = clock.startedAt + BOLT_DURATION_MS;
		stepStorm(clock, endedAt, true, () => 0);
		expect(clock.startedAt).toBe(-1);
		expect(clock.nextAt - endedAt).toBeGreaterThanOrEqual(BOLT_MIN_GAP_MS);
	});

	it('runs the manual environment commands without reading Granger', async () => {
		expect(dispatchCommand('environment auto').effect).toEqual({
			type: 'environment',
			action: 'auto'
		});
		expect(dispatchCommand('environment off').effect).toEqual({
			type: 'environment',
			action: 'off'
		});
		expect(dispatchCommand('environment status').effect).toBeUndefined();
		expect(dispatchCommand('environment status').lines[0]?.content).toBe('environment: status');
		expect(dispatchCommand('environment').lines[0]?.content).toBe(
			'Usage: environment [auto|status|off]'
		);

		expect(dispatchCommand('rain').effect).toEqual({ type: 'rain', action: 'moderate' });
		expect(dispatchCommand('rain light').effect).toEqual({ type: 'rain', action: 'light' });
		expect(dispatchCommand('rain heavy').effect).toEqual({ type: 'rain', action: 'heavy' });
		expect(dispatchCommand('rain off').effect).toEqual({ type: 'rain', action: 'off' });
		expect(dispatchCommand('glass on').effect).toEqual({ type: 'glass', action: 'on' });
		expect(dispatchCommand('glass off').effect).toEqual({ type: 'glass', action: 'off' });
		expect(dispatchCommand('glass').lines[0]?.content).toBe('Usage: glass <on|off>');
		expect(dispatchCommand('heat').effect).toEqual({ type: 'heat', action: 'on' });
		expect(dispatchCommand('heat off').effect).toEqual({ type: 'heat', action: 'off' });
		expect(dispatchCommand('fog').effect).toEqual({ type: 'fog', action: 'on' });
		expect(dispatchCommand('fog off').effect).toEqual({ type: 'fog', action: 'off' });
		expect(dispatchCommand('storm').effect).toEqual({ type: 'storm', action: 'on' });
		expect(dispatchCommand('storm off').effect).toEqual({ type: 'storm', action: 'off' });

		rememberObservation(weather('snow'), Date.now());
		expect(observationIsFresh(Date.now())).toBe(true);
		await performEffect({ type: 'rain', action: 'heavy' });
		expect(readManual().atmosphere).toEqual({ kind: 'rain', intensity: 'heavy' });
		expect(readSnowSession().weather?.condition).toBe('snow');
		expect(readSnowSession().mode).toBe('auto');

		await performEffect({ type: 'glass', action: 'on' });
		expect(readManual().glass).toBe(true);
		expect(readManual().atmosphere.kind).toBe('rain');

		await performEffect({ type: 'storm', action: 'on' });
		expect(readManual().atmosphere.kind).toBe('storm');
		await performEffect({ type: 'storm', action: 'off' });
		expect(readManual().atmosphere.kind).toBe('clear');

		await performEffect({ type: 'environment', action: 'auto' });
		expect(readManual().atmosphere.kind).toBe('auto');
		await performEffect({ type: 'environment', action: 'off' });
		expect(readSnowSession().mode).toBe('off');
		expect(readManual().atmosphere.kind).toBe('off');
		expect(readManual().glass).toBe(false);
	});
});
