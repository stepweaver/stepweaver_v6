<script lang="ts">
	import { onMount } from 'svelte';
	import {
		ENVIRONMENT_REFRESH_MS,
		environmentEffectsVisible,
		environmentShouldRequest,
		readEnvironmentPreference,
		subscribeEnvironment
	} from '$lib/effects/environment';
	import { refreshGrangerWeather } from '$lib/effects/granger';
	import { readSnowSession, subscribeSnowSession } from '$lib/effects/snow/session';
	import Snowfall from './Snowfall.svelte';

	let visible = $state(false);

	onMount(() => {
		const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
		let reduced = motion.matches;
		let timer = 0;
		let controller: AbortController | null = null;
		let fetchedAt = 0;
		let inFlight = false;
		let disposed = false;

		function sync() {
			visible = environmentEffectsVisible({
				reducedMotion: reduced,
				preference: readEnvironmentPreference(),
				mode: readSnowSession().mode
			});
		}

		function clearTimer() {
			window.clearTimeout(timer);
			timer = 0;
		}

		function schedule(wait: number) {
			clearTimer();
			timer = window.setTimeout(() => {
				void pull();
			}, wait);
		}

		async function pull() {
			const preference = readEnvironmentPreference();
			const mode = readSnowSession().mode;
			if (
				!environmentShouldRequest({
					reducedMotion: reduced,
					hidden: document.hidden,
					preference,
					mode
				})
			) {
				controller?.abort();
				controller = null;
				inFlight = false;
				clearTimer();
				return;
			}
			const age = fetchedAt === 0 ? ENVIRONMENT_REFRESH_MS : Date.now() - fetchedAt;
			if (age < ENVIRONMENT_REFRESH_MS) {
				schedule(ENVIRONMENT_REFRESH_MS - age);
				return;
			}
			if (inFlight) return;
			const next = new AbortController();
			controller = next;
			inFlight = true;
			const ok = await refreshGrangerWeather(fetch, next.signal);
			if (controller === next) inFlight = false;
			if (disposed || next.signal.aborted) return;
			if (ok) fetchedAt = Date.now();
			schedule(ENVIRONMENT_REFRESH_MS);
		}

		function onMotion() {
			reduced = motion.matches;
			sync();
			void pull();
		}

		function onVisibility() {
			if (document.hidden) {
				controller?.abort();
				controller = null;
				inFlight = false;
				clearTimer();
				return;
			}
			void pull();
		}

		sync();
		void pull();
		// A background tab defers this frame until it is visible, which covers a
		// load that began hidden and never received a visibility event.
		const retry = requestAnimationFrame(() => {
			if (!disposed) void pull();
		});
		const unsubscribeEnvironment = subscribeEnvironment(() => {
			sync();
			void pull();
		});
		const unsubscribeSnow = subscribeSnowSession(sync);
		motion.addEventListener('change', onMotion);
		document.addEventListener('visibilitychange', onVisibility);
		window.addEventListener('pageshow', onVisibility);

		return () => {
			disposed = true;
			cancelAnimationFrame(retry);
			controller?.abort();
			clearTimer();
			unsubscribeEnvironment();
			unsubscribeSnow();
			motion.removeEventListener('change', onMotion);
			document.removeEventListener('visibilitychange', onVisibility);
			window.removeEventListener('pageshow', onVisibility);
		};
	});
</script>

{#if visible}
	<Snowfall />
{/if}
