import { GRANGER_INDIANA } from '$lib/effects/environment';
import type { WeatherReport } from '$lib/weather/format';
import type { WeatherChoice, WeatherLookup } from './lookup';

/** Development-only switch. Production builds pass `devMode: false` and cannot select it. */
export function weatherFixtureEnabled(devMode: boolean, source: string | undefined): boolean {
	return devMode && source === 'fixture';
}

const GRANGER = { ...GRANGER_INDIANA, label: 'Granger, Indiana, US' };

const CHOICES: WeatherChoice[] = [
	{ lat: 41.683, lon: -86.25, label: 'South Bend, Indiana, US' },
	{ lat: 46.663, lon: -123.728, label: 'South Bend, Washington, US' },
	{ lat: 41.984, lon: -97.917, label: 'South Bend, Nebraska, US' },
	{ lat: 41.212, lon: -79.37, label: 'South Bend, Pennsylvania, US' },
	{ lat: 33, lon: -97, label: 'South Bend, Texas, US' }
];

/**
 * Named scenes for tests and local fixture mode. The default Granger report
 * stays a mild clear day so existing lookups do not change with the season.
 * Pass `fixture=storm` (or another name) on the weather request to select one.
 */
export const WEATHER_PRESETS = {
	clear: { condition: 'clear sky', tempF: 42, humidity: 55, windMph: 8, windDeg: null },
	'snow-light': { condition: 'light snow', tempF: 28, humidity: 80, windMph: 6, windDeg: 270 },
	snow: { condition: 'snow', tempF: 24, humidity: 84, windMph: 9, windDeg: 240 },
	'snow-heavy': { condition: 'heavy snow', tempF: 18, humidity: 90, windMph: 14, windDeg: 90 },
	blizzard: { condition: 'blizzard', tempF: 12, humidity: 88, windMph: 32, windDeg: 270 },
	'rain-light': { condition: 'light rain', tempF: 52, humidity: 86, windMph: 8, windDeg: 200 },
	rain: { condition: 'moderate rain', tempF: 55, humidity: 90, windMph: 12, windDeg: 220 },
	'rain-heavy': {
		condition: 'heavy intensity rain',
		tempF: 58,
		humidity: 94,
		windMph: 18,
		windDeg: 250
	},
	storm: { condition: 'thunderstorm', tempF: 68, humidity: 92, windMph: 22, windDeg: 240 },
	fog: { condition: 'fog', tempF: 45, humidity: 98, windMph: 2, windDeg: 10 },
	mist: { condition: 'mist', tempF: 48, humidity: 96, windMph: 3, windDeg: 180 },
	heat: { condition: 'clear sky', tempF: 94, humidity: 38, windMph: 5, windDeg: 180 }
} as const;

export type WeatherPresetName = keyof typeof WEATHER_PRESETS;

export function lookupWeatherFixture(input: {
	query?: string;
	lat?: string | null;
	lon?: string | null;
	forecast?: boolean;
	preset?: string | null;
}): WeatherLookup {
	const latText = input.lat?.trim() ?? '';
	const lonText = input.lon?.trim() ?? '';
	if (latText || lonText) {
		const lat = Number(latText);
		const lon = Number(lonText);
		if (!validLatLon(lat, lon)) return { ok: false, status: 400, error: 'Invalid coordinates.' };
		if (near(GRANGER.lat, lat) && near(GRANGER.lon, lon)) {
			return {
				ok: true,
				status: 200,
				report: report(GRANGER.label, input.forecast === true, input.preset)
			};
		}
		const match = CHOICES.find((choice) => near(choice.lat, lat) && near(choice.lon, lon));
		if (!match) return { ok: false, status: 404, error: 'Location not found.' };
		return {
			ok: true,
			status: 200,
			report: report(match.label, input.forecast === true, input.preset)
		};
	}

	const query = input.query?.trim() ?? '';
	if (!query) return { ok: false, status: 400, error: 'Missing a city or coordinates.' };
	if (query.length > 120) return { ok: false, status: 400, error: 'City name is too long.' };
	if (query.toLowerCase() === 'unconfigured') {
		return { ok: false, status: 503, error: 'Weather is not configured.' };
	}
	if (query.toLowerCase().startsWith('granger')) {
		return {
			ok: true,
			status: 200,
			report: report(GRANGER.label, input.forecast === true, input.preset)
		};
	}
	if (query.toLowerCase() === 'south bend') {
		return { ok: true, status: 200, choices: CHOICES.map((choice) => ({ ...choice })) };
	}
	return { ok: false, status: 404, error: 'Location not found.' };
}

function validLatLon(lat: number, lon: number): boolean {
	return (
		Number.isFinite(lat) &&
		Number.isFinite(lon) &&
		lat >= -90 &&
		lat <= 90 &&
		lon >= -180 &&
		lon <= 180
	);
}

function near(expected: number, actual: number): boolean {
	return Math.abs(expected - actual) < 0.001;
}

function report(location: string, forecast: boolean, preset?: string | null): WeatherReport {
	const selected =
		preset && preset in WEATHER_PRESETS
			? WEATHER_PRESETS[preset as WeatherPresetName]
			: WEATHER_PRESETS.clear;
	const tempC = Math.round(((selected.tempF - 32) * 5) / 9);
	return {
		location,
		condition: selected.condition,
		tempF: selected.tempF,
		tempC,
		humidity: selected.humidity,
		windMph: selected.windMph,
		windDeg: selected.windDeg,
		timezoneOffsetSeconds: -18_000,
		forecast: forecast
			? [
					{
						at: 1_700_000_000,
						condition: selected.condition,
						highF: selected.tempF + 4,
						lowF: selected.tempF - 6
					}
				]
			: []
	};
}
