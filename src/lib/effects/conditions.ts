import type { EnvironmentPreference } from '$lib/effects/environment';
import type { ManualAtmosphere, ManualSnapshot } from '$lib/effects/manual';
import { RAIN_MOBILE_SCALE, RAIN_SPAWN_PER_SECOND } from '$lib/effects/rain/simulation';
import {
	BLIZZARD_SPAWN_PER_SECOND,
	BLIZZARD_WIND_X,
	intensityFromCondition,
	meltRate,
	MOBILE_SPAWN_SCALE,
	snowForces,
	windDrift
} from '$lib/effects/snow/weather';
import type { SnowForces, SnowWeather } from '$lib/effects/snow/types';
import type { Blend } from './transition';

export const HEAT_TEMP_F = 86;
export const BLIZZARD_WIND_MPH = 28;

export type SceneName = 'clear' | 'snow' | 'blizzard' | 'rain' | 'heat' | 'fog' | 'mist' | 'storm';

export type ChannelTarget = {
	snow: number;
	snowForces: SnowForces;
	rain: number;
	rainSpawn: number;
	rainWind: number;
	heat: number;
	fog: number;
	storm: number;
	glass: number;
	dryPerSecond: number;
	scene: SceneName;
	intensity: string;
};

const STILL: SnowForces = { spawnPerSecond: 0, windX: 0, meltPerSecond: 0 };

export function resolveChannels(input: {
	manual: ManualAtmosphere;
	glass: boolean;
	weather: SnowWeather | null;
	fresh: boolean;
	mobile: boolean;
}): ChannelTarget {
	const glass = input.glass ? 1 : 0;
	if (input.manual.kind === 'off') return idle(glass, 0, 0, 'clear');
	if (input.manual.kind === 'clear') return idle(glass, 1.15, 0.05, 'clear');
	if (input.manual.kind === 'snow') return manualSnow(input.manual.intensity, input.mobile, glass);
	if (input.manual.kind === 'rain') return manualRain(input.manual.intensity, input.mobile, glass);
	if (input.manual.kind === 'heat') return manualHeat(glass);
	if (input.manual.kind === 'fog') return manualFog(glass);
	if (input.manual.kind === 'storm') return manualStorm(input.mobile, glass);
	if (!input.fresh || !input.weather) return idle(glass, 0.85, 0.05, 'clear');
	return fromWeather(input.weather, input.mobile, glass);
}

export function blendTarget(channels: ChannelTarget): Blend {
	return {
		snow: channels.snow,
		rain: channels.rain,
		heat: channels.heat,
		fog: channels.fog,
		storm: channels.storm,
		glass: channels.glass
	};
}

export function presentSnow(channels: ChannelTarget, blend: Blend): SnowForces {
	return {
		spawnPerSecond: channels.snowForces.spawnPerSecond * blend.snow,
		windX: channels.snowForces.windX,
		meltPerSecond: channels.snowForces.meltPerSecond
	};
}

export function presentRain(
	channels: ChannelTarget,
	blend: Blend
): {
	spawnPerSecond: number;
	windX: number;
	dryPerSecond: number;
} {
	return {
		spawnPerSecond: channels.rainSpawn * blend.rain,
		windX: channels.rainWind,
		dryPerSecond: channels.dryPerSecond
	};
}

export function environmentStatus(input: {
	preference: EnvironmentPreference | null;
	manual: ManualSnapshot;
	weather: SnowWeather | null;
	fresh: boolean;
	ageMs: number | null;
	motion: string;
	scene: SceneName;
}): { content: string; tone: 'success' | 'dimmed' }[] {
	return [
		{ content: 'environment: status', tone: 'success' },
		{ content: `  control: ${controlLabel(input.preference)}`, tone: 'dimmed' },
		{ content: `  manual: ${manualLabel(input.manual.atmosphere)}`, tone: 'dimmed' },
		{ content: `  scene: ${input.scene}`, tone: 'dimmed' },
		{ content: `  glass: ${input.manual.glass ? 'on' : 'off'}`, tone: 'dimmed' },
		{ content: weatherLine(input.weather, input.fresh, input.ageMs), tone: 'dimmed' },
		{ content: `  motion: ${input.motion}`, tone: 'dimmed' }
	];
}

function manualSnow(
	intensity: 'light' | 'moderate' | 'heavy' | 'blizzard',
	mobile: boolean,
	glass: number
): ChannelTarget {
	const forces = snowForces(intensity, null, mobile);
	return {
		snow: 1,
		snowForces: forces,
		rain: 0,
		rainSpawn: 0,
		rainWind: 0,
		heat: 0,
		fog: 0,
		storm: 0,
		glass,
		dryPerSecond: 0.05,
		scene: intensity === 'blizzard' ? 'blizzard' : 'snow',
		intensity
	};
}

function manualRain(
	intensity: 'light' | 'moderate' | 'heavy',
	mobile: boolean,
	glass: number
): ChannelTarget {
	const density = mobile ? RAIN_MOBILE_SCALE : 1;
	return {
		...idle(glass, 1.2, 0.02, 'rain'),
		rain: 1,
		rainSpawn: RAIN_SPAWN_PER_SECOND[intensity] * density,
		rainWind: intensity === 'heavy' ? 34 : intensity === 'light' ? 14 : 22,
		fog: intensity === 'heavy' ? 0.14 : 0,
		intensity
	};
}

function manualHeat(glass: number): ChannelTarget {
	return {
		...idle(glass, 2, 0.2, 'heat'),
		heat: 1,
		fog: 0.2,
		intensity: 'heat'
	};
}

function manualFog(glass: number): ChannelTarget {
	return {
		...idle(glass, 0.7, 0.05, 'fog'),
		fog: 0.82,
		intensity: 'fog'
	};
}

function manualStorm(mobile: boolean, glass: number): ChannelTarget {
	const density = mobile ? RAIN_MOBILE_SCALE : 1;
	return {
		...idle(glass, 1.2, 0.03, 'storm'),
		rain: 1,
		rainSpawn: RAIN_SPAWN_PER_SECOND.heavy * density,
		rainWind: 30,
		fog: 0.3,
		storm: 1,
		intensity: 'heavy'
	};
}

function fromWeather(weather: SnowWeather, mobile: boolean, glass: number): ChannelTarget {
	const text = weather.condition.toLowerCase();
	const temp = finite(weather.tempF);
	const humidity = finite(weather.humidity);
	const wind = windDrift(weather);
	const snowing = /snow|flurr|sleet|blizzard|wintry/.test(text);
	const raining = /rain|drizzle|shower/.test(text) && !snowing;
	const thunder = /thunder/.test(text);
	const foggy = /\bfog\b/.test(text);
	const misty = /mist/.test(text);
	const hazy = /haze|smoke/.test(text);
	const hot = temp !== null && temp >= HEAT_TEMP_F;
	const warm = temp !== null && temp > 32;
	const melt = warm ? meltRate(weather) : 0;

	if (thunder) {
		const density = mobile ? RAIN_MOBILE_SCALE : 1;
		return {
			...idle(glass, Math.max(melt, 1), 0.03, 'storm'),
			rain: 1,
			rainSpawn: RAIN_SPAWN_PER_SECOND.heavy * density,
			rainWind: wind || 24,
			fog: 0.32,
			storm: 1,
			intensity: 'heavy'
		};
	}
	if (snowing) {
		const level = intensityFromCondition(weather.condition);
		const blizzard =
			/blizzard/.test(text) ||
			(level === 'heavy' && (finite(weather.windMph) ?? 0) >= BLIZZARD_WIND_MPH);
		if (blizzard) {
			const density = mobile ? MOBILE_SPAWN_SCALE : 1;
			return {
				...idle(glass, melt, 0.04, 'blizzard'),
				snow: 1,
				snowForces: {
					spawnPerSecond: BLIZZARD_SPAWN_PER_SECOND * density,
					windX: wind || BLIZZARD_WIND_X,
					meltPerSecond: melt
				},
				intensity: 'blizzard'
			};
		}
		const mode = level === 'none' ? 'moderate' : level;
		const forces = snowForces(mode, weather, mobile);
		return {
			...idle(glass, forces.meltPerSecond, 0.04, 'snow'),
			snow: 1,
			snowForces: forces,
			intensity: mode
		};
	}
	if (raining) {
		const intensity = rainLevel(text);
		const density = mobile ? RAIN_MOBILE_SCALE : 1;
		return {
			...idle(glass, Math.max(melt, 0.6), 0.025, 'rain'),
			rain: 1,
			rainSpawn: RAIN_SPAWN_PER_SECOND[intensity] * density,
			rainWind: wind || (intensity === 'light' ? 12 : 20),
			fog: intensity === 'heavy' ? 0.16 : misty ? 0.22 : 0,
			intensity
		};
	}
	if (foggy) return { ...idle(glass, melt, 0.05, 'fog'), fog: 0.8, intensity: 'fog' };
	if (misty || (humidity !== null && humidity >= 92 && !hot)) {
		return { ...idle(glass, melt, 0.05, 'mist'), fog: 0.38, intensity: 'mist' };
	}
	if (hot) {
		return {
			...idle(glass, Math.max(melt, 2), 0.18, 'heat'),
			heat: 1,
			fog: hazy || (humidity !== null && humidity >= 55) ? 0.24 : 0.16,
			intensity: 'heat'
		};
	}
	if (hazy) {
		const warmHaze = temp !== null && temp >= 78;
		return {
			...idle(glass, melt, 0.08, warmHaze ? 'heat' : 'mist'),
			heat: warmHaze ? 0.45 : 0,
			fog: 0.3,
			intensity: warmHaze ? 'heat' : 'mist'
		};
	}
	return { ...idle(glass, melt, warm ? 0.12 : 0.05, 'clear'), intensity: 'clear' };
}

function rainLevel(text: string): 'light' | 'moderate' | 'heavy' {
	if (/heavy|extreme|violent/.test(text)) return 'heavy';
	if (/light|drizzle/.test(text)) return 'light';
	return 'moderate';
}

function idle(
	glass: number,
	meltPerSecond: number,
	dryPerSecond: number,
	scene: SceneName
): ChannelTarget {
	return {
		snow: 0,
		snowForces: { ...STILL, meltPerSecond },
		rain: 0,
		rainSpawn: 0,
		rainWind: 0,
		heat: 0,
		fog: 0,
		storm: 0,
		glass,
		dryPerSecond,
		scene,
		intensity: 'none'
	};
}

function controlLabel(preference: EnvironmentPreference | null): string {
	if (preference === 'off') return 'off';
	if (preference === 'on') return 'on';
	return 'automatic';
}

function manualLabel(atmosphere: ManualAtmosphere): string {
	if (atmosphere.kind === 'snow' || atmosphere.kind === 'rain') {
		return `${atmosphere.kind} ${atmosphere.intensity}`;
	}
	return atmosphere.kind;
}

function weatherLine(weather: SnowWeather | null, fresh: boolean, ageMs: number | null): string {
	if (!weather || !weather.condition.trim()) {
		return '  weather: unavailable. automatic mode stays idle until Granger weather is read';
	}
	const temp =
		weather.tempF === null ? 'temperature unavailable' : `${Math.round(weather.tempF)}°F`;
	const age = ageMs === null ? '' : `, ${formatAge(ageMs)}`;
	if (!fresh) {
		return `  weather: ${weather.condition}, ${temp}${age}, stale. automatic mode is idle`;
	}
	return `  weather: ${weather.condition}, ${temp}${age}. automatic mode follows Granger, Indiana`;
}

function formatAge(ageMs: number): string {
	const minutes = Math.max(0, Math.round(ageMs / 60000));
	if (minutes < 1) return 'just read';
	return `${minutes}m old`;
}

function finite(value: number | null | undefined): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
