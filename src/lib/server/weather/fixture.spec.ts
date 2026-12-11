import { describe, expect, it } from 'vitest';
import { lookupWeatherFixture, weatherFixtureEnabled } from './fixture';

describe('weather fixture', () => {
	it('stays off in production even when the source is requested', () => {
		expect(weatherFixtureEnabled(false, 'fixture')).toBe(false);
		expect(weatherFixtureEnabled(true, 'fixture')).toBe(true);
		expect(weatherFixtureEnabled(true, undefined)).toBe(false);
	});

	it('reports weather as unconfigured, then resolves a chosen location', () => {
		expect(lookupWeatherFixture({ query: 'unconfigured' })).toEqual({
			ok: false,
			status: 503,
			error: 'Weather is not configured.'
		});
		const choices = lookupWeatherFixture({ query: 'South Bend', forecast: true });
		expect(choices.ok).toBe(true);
		if (!choices.ok || !('choices' in choices)) throw new Error('expected location choices');
		expect(choices.choices).toHaveLength(5);
		expect(choices.choices[0]?.label).toBe('South Bend, Indiana, US');

		const selected = lookupWeatherFixture({
			lat: String(choices.choices[0]?.lat),
			lon: String(choices.choices[0]?.lon),
			forecast: true
		});
		expect(selected.ok).toBe(true);
		if (!selected.ok || !('report' in selected)) throw new Error('expected a weather report');
		expect(selected.report.location).toBe('South Bend, Indiana, US');
		expect(selected.report.tempF).toBe(42);
		expect(selected.report.forecast).toHaveLength(1);
	});

	it('resolves the configured Granger observation', () => {
		const byCoordinates = lookupWeatherFixture({ lat: '41.753', lon: '-86.111' });
		expect(byCoordinates.ok).toBe(true);
		if (!byCoordinates.ok || !('report' in byCoordinates)) throw new Error('expected a report');
		expect(byCoordinates.report.location).toBe('Granger, Indiana, US');
		expect(byCoordinates.report.forecast).toEqual([]);
		const byName = lookupWeatherFixture({ query: 'Granger, IN', forecast: true });
		expect(byName.ok).toBe(true);
		if (!byName.ok || !('report' in byName)) throw new Error('expected a report');
		expect(byName.report.forecast).toHaveLength(1);
	});

	it('selects a synthetic scene without changing the default clear day', () => {
		const storm = lookupWeatherFixture({ lat: '41.753', lon: '-86.111', preset: 'storm' });
		expect(storm.ok).toBe(true);
		if (!storm.ok || !('report' in storm)) throw new Error('expected a storm report');
		expect(storm.report.condition).toBe('thunderstorm');
		expect(storm.report.tempF).toBe(68);

		const heat = lookupWeatherFixture({ query: 'Granger', preset: 'heat' });
		expect(heat.ok).toBe(true);
		if (!heat.ok || !('report' in heat)) throw new Error('expected a heat report');
		expect(heat.report.tempF).toBe(94);

		const unknown = lookupWeatherFixture({ lat: '41.753', lon: '-86.111', preset: 'monsoon' });
		expect(unknown.ok).toBe(true);
		if (!unknown.ok || !('report' in unknown)) throw new Error('expected the default report');
		expect(unknown.report.condition).toBe('clear sky');
		expect(unknown.report.tempF).toBe(42);
	});

	it('does not invent a report for an unknown place', () => {
		expect(lookupWeatherFixture({ query: 'Atlantis' }).ok).toBe(false);
		expect(lookupWeatherFixture({ lat: '10', lon: '10' }).ok).toBe(false);
	});
});
