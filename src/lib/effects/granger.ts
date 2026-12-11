import { GRANGER_INDIANA } from '$lib/effects/environment';
import { rememberSnowWeather } from '$lib/effects/snow/session';
import { snowWeatherFromReport } from '$lib/effects/snow/weather';
import type { WeatherReport } from '$lib/weather/format';

/**
 * Current conditions only. The forecast is a terminal lookup, not an input to the effect.
 * A failure leaves the last successful Granger reading in place. The scene stops
 * following it once the observation is older than the freshness bound.
 */
export async function refreshGrangerWeather(
	fetchImpl: typeof fetch = fetch,
	signal?: AbortSignal
): Promise<boolean> {
	if (signal?.aborted) return false;
	try {
		const params = new URLSearchParams({
			lat: String(GRANGER_INDIANA.lat),
			lon: String(GRANGER_INDIANA.lon)
		});
		const response = await fetchImpl(`/api/weather?${params}`, {
			signal,
			headers: { accept: 'application/json' }
		});
		if (!response.ok || signal?.aborted) return false;
		const data = (await response.json()) as unknown;
		if (signal?.aborted || !isReport(data)) return false;
		rememberSnowWeather(snowWeatherFromReport(data));
		return true;
	} catch {
		return false;
	}
}

function isReport(value: unknown): value is WeatherReport {
	if (!value || typeof value !== 'object') return false;
	const report = value as Partial<WeatherReport>;
	return (
		typeof report.location === 'string' && typeof report.condition === 'string' && 'tempF' in report
	);
}
