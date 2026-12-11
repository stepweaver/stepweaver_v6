import type { WeatherReport } from '$lib/weather/format';
import type { SnowAction, SnowForces, SnowMode, SnowSessionSnapshot, SnowWeather } from './types';

/**
 * Desktop flakes per second. Mobile multiplies these by MOBILE_SPAWN_SCALE so a
 * 100-flake phone budget can still tell heavy apart from moderate.
 * Fall speed in the simulation is tuned against these rates.
 */
export const SNOW_SPAWN_PER_SECOND: Record<'light' | 'moderate' | 'heavy', number> = {
	light: 8,
	moderate: 20,
	heavy: 40
};

/** Denser than heavy, with a fixed crosswind so the command does not borrow Granger's wind. */
export const BLIZZARD_SPAWN_PER_SECOND = 64;
export const BLIZZARD_WIND_X = 36;

export const MOBILE_SPAWN_SCALE = 0.42;
const FREEZING_F = 32;

export function snowWeatherFromReport(report: WeatherReport): SnowWeather {
	return {
		condition: typeof report.condition === 'string' ? report.condition : '',
		tempF: finiteOrNull(report.tempF),
		windMph: finiteOrNull(report.windMph),
		windDeg: finiteOrNull(report.windDeg),
		humidity: finiteOrNull(report.humidity)
	};
}

export function intensityFromCondition(condition: string): 'none' | 'light' | 'moderate' | 'heavy' {
	const text = condition.toLowerCase();
	if (!/snow|flurr|sleet|blizzard|wintry/.test(text)) return 'none';
	if (/heavy|blizzard|storm/.test(text)) return 'heavy';
	if (/light|flurr/.test(text)) return 'light';
	return 'moderate';
}

/**
 * OpenWeather degrees are the heading the wind comes from.
 * A west wind (270) blows flakes toward the right of the screen.
 * Missing speed or direction contributes no wind rather than a guessed heading.
 */
export function windDrift(weather: SnowWeather | null): number {
	if (!weather) return 0;
	const mph = finiteOrNull(weather.windMph);
	const degrees = finiteOrNull(weather.windDeg);
	if (mph === null || mph <= 0 || degrees === null || degrees < 0 || degrees > 360) return 0;
	const from = (degrees * Math.PI) / 180;
	return -Math.sin(from) * Math.min(mph, 40) * 2.4;
}

export function meltRate(weather: SnowWeather | null): number {
	const temp = weather ? finiteOrNull(weather.tempF) : null;
	if (temp === null || temp <= FREEZING_F) return 0;
	return Math.min((temp - FREEZING_F) * 0.45, 6);
}

/**
 * Manual light, moderate, and heavy ignore the stored temperature and wind.
 * They simulate a freezing day so a warm last observation cannot melt or
 * redirect a mode the visitor chose. Automatic mode is the one that melts,
 * drifts, and chooses intensity from the latest successful weather lookup.
 */
export function snowForces(
	mode: SnowMode,
	weather: SnowWeather | null,
	mobile: boolean
): SnowForces {
	if (mode === 'off') return { spawnPerSecond: 0, windX: 0, meltPerSecond: 0 };
	const density = mobile ? MOBILE_SPAWN_SCALE : 1;
	if (mode === 'blizzard') {
		return {
			spawnPerSecond: BLIZZARD_SPAWN_PER_SECOND * density,
			windX: BLIZZARD_WIND_X,
			meltPerSecond: 0
		};
	}
	if (mode !== 'auto') {
		return {
			spawnPerSecond: SNOW_SPAWN_PER_SECOND[mode] * density,
			windX: 0,
			meltPerSecond: 0
		};
	}
	const level = weather ? intensityFromCondition(weather.condition) : 'none';
	const spawn = level === 'none' ? 0 : SNOW_SPAWN_PER_SECOND[level] * density;
	return {
		spawnPerSecond: spawn,
		windX: windDrift(weather),
		meltPerSecond: meltRate(weather)
	};
}

export function interpretSnowCommand(args: string[]): SnowAction | 'status' | null {
	if (args.length > 1) return null;
	const word = args[0]?.toLowerCase();
	if (!word) return 'moderate';
	if (
		word === 'light' ||
		word === 'heavy' ||
		word === 'blizzard' ||
		word === 'off' ||
		word === 'clear' ||
		word === 'auto' ||
		word === 'status'
	) {
		return word;
	}
	return null;
}

export function snowMotionLabel(reducedMotion: boolean, documentHidden: boolean): string {
	if (reducedMotion) return 'reduced';
	if (documentHidden) return 'paused';
	return 'running';
}

/**
 * Automatic intensity, wind, and melt follow the shared Granger observation.
 * A failed refresh leaves that reading in place until it is older than the
 * freshness bound, after which automatic mode idles. This command does not
 * request a new forecast.
 */
export function snowStatusReport(
	snapshot: SnowSessionSnapshot,
	motion: string
): { content: string; tone: 'success' | 'dimmed' }[] {
	return [
		{ content: 'snow: status', tone: 'success' },
		{ content: `  mode: ${snapshot.mode}`, tone: 'dimmed' },
		{ content: statusWeather(snapshot), tone: 'dimmed' },
		{ content: `  motion: ${motion}`, tone: 'dimmed' }
	];
}

function statusWeather(snapshot: SnowSessionSnapshot): string {
	const weather = snapshot.weather;
	if (!weather || !weather.condition.trim()) {
		return '  weather: unavailable. automatic mode stays idle until Granger weather is read';
	}
	const temp =
		weather.tempF === null ? 'temperature unavailable' : `${Math.round(weather.tempF)}°F`;
	return `  weather: ${weather.condition}, ${temp}. automatic mode follows Granger, Indiana`;
}

export function snowReport(
	action: SnowAction,
	weather: SnowWeather | null
): { content: string; tone: 'success' | 'dimmed' }[] {
	if (action === 'clear') return [{ content: 'snow: cleared', tone: 'success' }];
	const lines: { content: string; tone: 'success' | 'dimmed' }[] = [
		{ content: `snow: ${action}`, tone: 'success' }
	];
	if (action === 'auto') lines.push({ content: autoDetail(weather), tone: 'dimmed' });
	return lines;
}

function autoDetail(weather: SnowWeather | null): string {
	if (!weather || !weather.condition.trim()) return '  Granger weather unavailable';
	const temp =
		weather.tempF === null ? 'temperature unavailable' : `${Math.round(weather.tempF)}°F`;
	const wind =
		weather.windDeg === null
			? 'wind direction unavailable'
			: `wind ${Math.round(weather.windDeg)}°`;
	return `  ${weather.condition}, ${temp}, ${wind}`;
}

function finiteOrNull(value: number | null | undefined): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
