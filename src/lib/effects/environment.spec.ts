import { beforeEach, describe, expect, it, vi } from 'vitest';
import { refreshGrangerWeather } from '$lib/effects/granger';
import {
	observationIsFresh,
	rememberObservation,
	OBSERVATION_MAX_AGE_MS
} from '$lib/effects/observation';
import {
	applySnowAction,
	readSnowSession,
	resetSnowSession,
	setEnvironmentalEffects
} from '$lib/effects/snow/session';
import {
	ENVIRONMENT_STORAGE_KEY,
	environmentControlPressed,
	environmentEffectsVisible,
	environmentShouldRequest,
	readEnvironmentPreference
} from './environment';

const store = new Map<string, string>();

describe('environmental effects', () => {
	beforeEach(() => {
		store.clear();
		vi.stubGlobal('localStorage', {
			getItem: (key: string) => store.get(key) ?? null,
			setItem: (key: string, value: string) => {
				store.set(key, value);
			},
			removeItem: (key: string) => {
				store.delete(key);
			}
		});
		resetSnowSession();
	});

	it('stays quiet for reduced motion, a hidden tab, and an explicit off choice', () => {
		expect(environmentControlPressed(false, null)).toBe(true);
		expect(environmentControlPressed(true, null)).toBe(false);
		expect(environmentControlPressed(true, 'on')).toBe(true);
		expect(environmentEffectsVisible({ reducedMotion: true, preference: 'on', mode: 'auto' })).toBe(
			false
		);
		expect(
			environmentShouldRequest({
				reducedMotion: true,
				hidden: false,
				preference: 'on',
				mode: 'auto'
			})
		).toBe(false);
		expect(
			environmentShouldRequest({
				reducedMotion: false,
				hidden: true,
				preference: null,
				mode: 'auto'
			})
		).toBe(false);
		expect(
			environmentShouldRequest({
				reducedMotion: false,
				hidden: false,
				preference: 'off',
				mode: 'auto'
			})
		).toBe(false);
		expect(
			environmentShouldRequest({
				reducedMotion: false,
				hidden: false,
				preference: null,
				mode: 'heavy'
			})
		).toBe(true);
		expect(
			environmentEffectsVisible({ reducedMotion: false, preference: null, mode: 'auto' })
		).toBe(true);
		expect(environmentEffectsVisible({ reducedMotion: false, preference: null, mode: 'off' })).toBe(
			false
		);
	});

	it('persists one on or off choice and returns to automatic weather when enabled', () => {
		setEnvironmentalEffects(false);
		expect(readEnvironmentPreference()).toBe('off');
		expect(store.get(ENVIRONMENT_STORAGE_KEY)).toBe('off');
		expect(readSnowSession().mode).toBe('off');
		expect(readSnowSession().clearGeneration).toBe(1);

		resetSnowSession();
		store.set(ENVIRONMENT_STORAGE_KEY, 'off');
		expect(readEnvironmentPreference()).toBe('off');

		setEnvironmentalEffects(true);
		expect(readEnvironmentPreference()).toBe('on');
		expect(readSnowSession().mode).toBe('auto');
		expect(store.get(ENVIRONMENT_STORAGE_KEY)).toBe('on');
	});

	it('lets a terminal snow command enable or disable the same choice', () => {
		applySnowAction('heavy');
		expect(readEnvironmentPreference()).toBe('on');
		expect(readSnowSession().mode).toBe('heavy');
		applySnowAction('clear');
		expect(readEnvironmentPreference()).toBe('on');
		expect(readSnowSession().mode).toBe('heavy');
		applySnowAction('off');
		expect(readEnvironmentPreference()).toBe('off');
		expect(readSnowSession().mode).toBe('off');
		applySnowAction('auto');
		expect(readEnvironmentPreference()).toBe('on');
		expect(readSnowSession().mode).toBe('auto');
	});

	it('keeps the Granger observation when a later refresh fails', async () => {
		const ok = await refreshGrangerWeather(async (input) => {
			const url = String(input);
			expect(url).toContain('/api/weather?lat=41.753&lon=-86.111');
			expect(url).not.toContain('forecast');
			return Response.json({
				location: 'Granger, Indiana, US',
				condition: 'light snow',
				tempF: 28,
				tempC: -2,
				humidity: 70,
				windMph: 10,
				windDeg: 90,
				timezoneOffsetSeconds: -18_000,
				forecast: []
			});
		});
		expect(ok).toBe(true);
		expect(readSnowSession().weather).toMatchObject({
			condition: 'light snow',
			tempF: 28,
			windMph: 10,
			windDeg: 90
		});

		const failed = await refreshGrangerWeather(async () =>
			Response.json({ error: 'Weather is unavailable.' }, { status: 503 })
		);
		expect(failed).toBe(false);
		expect(readSnowSession().weather?.condition).toBe('light snow');

		const controller = new AbortController();
		controller.abort();
		const aborted = await refreshGrangerWeather(async () => {
			throw new Error('should not fetch');
		}, controller.signal);
		expect(aborted).toBe(false);
		expect(readSnowSession().weather?.condition).toBe('light snow');
	});

	it('stops trusting a Granger reading after the freshness bound', () => {
		rememberObservation(
			{ condition: 'thunderstorm', tempF: 70, windMph: 20, windDeg: 200, humidity: 90 },
			0
		);
		expect(readSnowSession().weather?.condition).toBe('thunderstorm');
		expect(observationIsFresh(OBSERVATION_MAX_AGE_MS)).toBe(true);
		expect(observationIsFresh(OBSERVATION_MAX_AGE_MS + 1)).toBe(false);
		expect(readSnowSession().weather?.condition).toBe('thunderstorm');
	});
});
