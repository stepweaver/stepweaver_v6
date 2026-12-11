<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { onMount } from 'svelte';
	import { paintBolt, paintFog, paintHeat, paintStormShelf } from '$lib/effects/atmosphere/paint';
	import {
		createFogField,
		createHeatField,
		createStormClock,
		stepFog,
		stepHeat,
		stepStorm
	} from '$lib/effects/atmosphere/field';
	import {
		blendTarget,
		presentRain,
		presentSnow,
		resolveChannels,
		type ChannelTarget
	} from '$lib/effects/conditions';
	import {
		createEnvForces,
		createEnvInput,
		decayEnvInput,
		notePointer,
		noteScroll,
		writeEnvForces
	} from '$lib/effects/input/state';
	import { paintGlass } from '$lib/effects/glass/render';
	import {
		createGlassWorld,
		dismissGlass,
		glassHasBody,
		stepGlass,
		syncGlassViewport
	} from '$lib/effects/glass/simulation';
	import { readManual, subscribeManual } from '$lib/effects/manual';
	import { observationIsFresh, subscribeObservation } from '$lib/effects/observation';
	import { paintRain, rainPalette } from '$lib/effects/rain/render';
	import {
		createRainWorld,
		rainHasBody,
		stepRain,
		syncRainSurfaces,
		syncRainViewport
	} from '$lib/effects/rain/simulation';
	import { paintSnow, snowCanvasSize, snowPalette } from '$lib/effects/snow/render';
	import { readSnowSession, subscribeSnowSession } from '$lib/effects/snow/session';
	import {
		COLUMN_PX,
		consumeSnowClear,
		createSnowWorld,
		MOBILE_VIEWPORT_PX,
		simulationAllowed,
		snowHasBody,
		snowIsSettled,
		stepSnow,
		syncSurfaces,
		syncViewport,
		type SurfaceRect
	} from '$lib/effects/snow/simulation';
	import { createSurfaceCache } from '$lib/effects/snow/surfaces';
	import type { SnowSessionSnapshot } from '$lib/effects/snow/types';
	import { approachBlend, blendIsIdle, createBlend } from '$lib/effects/transition';
	import { currentTheme } from '$lib/theme/apply-theme';
	import type { ThemeId } from '$lib/theme/themes';

	let canvas = $state<HTMLCanvasElement>();
	let glassCanvas = $state<HTMLCanvasElement>();
	let refreshSurfaces: (() => void) | null = null;

	afterNavigate(() => {
		refreshSurfaces?.();
	});

	onMount(() => {
		const canvasEl = canvas;
		const glassEl = glassCanvas;
		const layer = canvasEl?.parentElement;
		if (!canvasEl || !glassEl || !layer) return;
		const node: HTMLCanvasElement = canvasEl;
		const glassNode: HTMLCanvasElement = glassEl;
		const host: HTMLElement = layer;

		const world = createSnowWorld(host.clientWidth || 1, host.clientHeight || 1);
		const rain = createRainWorld(host.clientWidth || 1, host.clientHeight || 1);
		const glass = createGlassWorld(host.clientWidth || 1, host.clientHeight || 1);
		let heat = createHeatField(host.clientWidth || 1, host.clientHeight || 1);
		let fog = createFogField(host.clientWidth || 1, host.clientHeight || 1);
		const storm = createStormClock(performance.now());
		const blend = createBlend();
		const surfaces = createSurfaceCache();
		const envInput = createEnvInput();
		const env = createEnvForces();
		let originX = 0;
		let originY = 0;
		let pointerStamp = 0;
		let scrollStamp = 0;
		const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
		const measured: SurfaceRect[] = [];
		let surfaceNodes: HTMLElement[] = [];
		let theme: ThemeId = currentTheme();
		let reduced = motion.matches;
		let snapshot: SnowSessionSnapshot = readSnowSession();
		let seenClear = snapshot.clearGeneration;
		let bolt = 0;
		let alive = true;
		let frame = 0;
		let lastTime = 0;
		let scale = 1;
		let viewWidth = 0;
		let viewHeight = 0;
		let channels: ChannelTarget = readChannels();
		let slowFrames = 0;
		let paintStride = 1;
		let framesSincePaint = 0;
		const ctx = node.getContext('2d');
		const glassCtx = glassNode.getContext('2d');

		function readChannels(): ChannelTarget {
			const manual = readManual();
			return resolveChannels({
				manual: manual.atmosphere,
				glass: manual.glass,
				weather: readSnowSession().weather,
				fresh: observationIsFresh(Date.now()),
				mobile: (viewWidth || host.clientWidth) < MOBILE_VIEWPORT_PX
			});
		}

		function collectSurfaces() {
			surfaceNodes = [];
			for (const element of document.querySelectorAll('[data-snow-surface]')) {
				if (element instanceof HTMLElement) surfaceNodes.push(element);
			}
		}

		function measureSurfaces(): SurfaceRect[] {
			measured.length = 0;
			const hostRect = host.getBoundingClientRect();
			let anon = 0;
			for (const element of surfaceNodes) {
				if (!element.isConnected) continue;
				const box = element.getBoundingClientRect();
				if (box.width < COLUMN_PX || box.height <= 0) continue;
				const named = element.getAttribute('data-snow-surface')?.trim() ?? '';
				const key = named.length > 0 ? named : `surface-${anon}`;
				anon += 1;
				measured.push({
					key,
					x: box.left - hostRect.left,
					y: box.top - hostRect.top,
					width: box.width
				});
			}
			return measured;
		}

		function resizeCanvas(target: HTMLCanvasElement, width: number, height: number) {
			const size = snowCanvasSize(width, height, window.devicePixelRatio || 1);
			scale = size.scale;
			if (target.width !== size.width || target.height !== size.height) {
				target.width = size.width;
				target.height = size.height;
			}
		}

		function ensureLayout(): { width: number; height: number } | null {
			const width = host.clientWidth;
			const height = host.clientHeight;
			if (width < 1 || height < 1) return null;
			if (width !== viewWidth || height !== viewHeight) {
				viewWidth = width;
				viewHeight = height;
				syncViewport(world, width, height);
				syncRainViewport(rain, width, height);
				syncGlassViewport(glass, width, height);
				heat = createHeatField(width, height);
				fog = createFogField(width, height);
				resizeCanvas(node, width, height);
				resizeCanvas(glassNode, width, height);
				surfaces.invalidate();
			}
			if (surfaces.isDirty()) {
				collectSurfaces();
				const rects = surfaces.read(measureSurfaces);
				syncSurfaces(world, rects);
				syncRainSurfaces(rain, rects);
			}
			return { width, height };
		}

		function renderAll() {
			if (!ensureLayout() || !ctx || !glassCtx) return;
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			ctx.clearRect(0, 0, node.width, node.height);
			ctx.imageSmoothingEnabled = false;
			paintFog(ctx, fog, blend.fog, theme);
			paintHeat(ctx, heat, blend.heat, viewWidth, viewHeight);
			paintStormShelf(ctx, blend.storm, viewWidth);
			paintSnow(ctx, world, snowPalette(theme), scale);
			paintRain(ctx, rain, rainPalette(theme), scale);
			paintBolt(ctx, bolt, viewWidth, viewHeight, Math.floor(storm.startedAt) || 3);
			glassCtx.setTransform(1, 0, 0, 1, 0, 0);
			glassCtx.clearRect(0, 0, glassNode.width, glassNode.height);
			glassCtx.imageSmoothingEnabled = false;
			if (blend.glass > 0.02) paintGlass(glassCtx, glass, theme, scale);
		}

		function clearCanvas() {
			if (ctx) {
				ctx.setTransform(1, 0, 0, 1, 0, 0);
				ctx.clearRect(0, 0, node.width, node.height);
			}
			if (glassCtx) {
				glassCtx.setTransform(1, 0, 0, 1, 0, 0);
				glassCtx.clearRect(0, 0, glassNode.width, glassNode.height);
			}
		}

		function mark() {
			channels = readChannels();
			const manual = readManual();
			node.dataset.mode = snapshot.mode;
			node.dataset.scene = channels.scene;
			node.dataset.intensity = channels.intensity;
			node.dataset.glass = manual.glass ? 'on' : 'off';
			node.dataset.motion = reduced ? 'reduced' : document.hidden ? 'hidden' : 'run';
			node.dataset.quality = paintStride > 1 ? 'reduced' : 'full';
			glassNode.dataset.glass = manual.glass ? 'on' : 'off';
		}

		function sceneResting(snowForce: ReturnType<typeof presentSnow>): boolean {
			if (
				channels.snow > 0 ||
				channels.rain > 0 ||
				channels.heat > 0 ||
				channels.fog > 0 ||
				channels.storm > 0 ||
				channels.glass > 0
			) {
				return false;
			}
			if (!blendIsIdle(blend)) return false;
			if (env.pointerStrength > 0.05 || Math.abs(env.scrollStrength) > 0.05) return false;
			if (!snowIsSettled(world, snowForce)) return false;
			if (rainHasBody(rain) || glassHasBody(glass)) return false;
			return bolt <= 0;
		}

		function stop() {
			cancelAnimationFrame(frame);
			frame = 0;
			lastTime = 0;
		}

		function tick(now: number) {
			if (!alive || !simulationAllowed(reduced, document.hidden)) {
				frame = 0;
				return;
			}
			const dt = lastTime === 0 ? 0.016 : (now - lastTime) / 1000;
			lastTime = now;
			const mobile =
				viewWidth > 0 ? viewWidth < MOBILE_VIEWPORT_PX : host.clientWidth < MOBILE_VIEWPORT_PX;
			if (mobile && dt > 0.034) slowFrames += 1;
			else slowFrames = Math.max(0, slowFrames - 1);
			if (slowFrames > 10) paintStride = 2;
			else if (slowFrames === 0) paintStride = 1;
			const box = ensureLayout();
			if (!box) {
				frame = 0;
				return;
			}
			channels = readChannels();
			approachBlend(blend, blendTarget(channels), dt);
			const snowForce = presentSnow(channels, blend);
			decayEnvInput(envInput, dt);
			writeEnvForces(envInput, env);
			stepSnow(world, dt, snowForce, env);
			stepRain(rain, dt, presentRain(channels, blend), env);
			stepGlass(
				glass,
				dt,
				{
					spawnPerSecond: blend.glass * (channels.rain > 0 ? 14 : 6),
					windX: channels.rainWind * 0.15
				},
				env
			);
			if (channels.glass === 0 && blend.glass < 0.02) dismissGlass(glass);
			stepHeat(heat, dt, box.width, box.height, env);
			stepFog(fog, dt, box.width, env);
			bolt = stepStorm(storm, now, channels.storm > 0.4 && blend.storm > 0.25, Math.random);
			framesSincePaint += 1;
			if (framesSincePaint >= paintStride) {
				renderAll();
				framesSincePaint = 0;
				mark();
			}
			if (sceneResting(snowForce)) {
				frame = 0;
				return;
			}
			frame = requestAnimationFrame(tick);
		}

		function ensureLoop() {
			if (!alive) return;
			mark();
			if (!simulationAllowed(reduced, document.hidden)) {
				stop();
				if (reduced) clearCanvas();
				return;
			}
			if (frame) return;
			lastTime = 0;
			frame = requestAnimationFrame(tick);
		}

		function invalidateAndPaint() {
			if (!alive || reduced) return;
			surfaces.invalidate();
			ensureLoop();
			if (!frame) renderAll();
		}

		function onTheme() {
			const next = currentTheme();
			if (next === theme) return;
			theme = next;
			if (reduced || frame) return;
			if (snowHasBody(world) || rainHasBody(rain) || glassHasBody(glass) || !blendIsIdle(blend)) {
				renderAll();
			}
		}

		function onMotion() {
			reduced = motion.matches;
			ensureLoop();
		}

		function onVisibility() {
			ensureLoop();
		}

		function applySnapshot(next: SnowSessionSnapshot) {
			seenClear = consumeSnowClear(world, seenClear, next.clearGeneration);
			snapshot = next;
			ensureLoop();
			if (!frame && !reduced) renderAll();
		}

		function refreshOrigin() {
			const rect = host.getBoundingClientRect();
			originX = rect.left;
			originY = rect.top;
		}

		function onPointerMove(event: PointerEvent) {
			const now = performance.now();
			const dt = pointerStamp === 0 ? 0 : (now - pointerStamp) / 1000;
			pointerStamp = now;
			notePointer(
				envInput,
				event.clientX - originX,
				event.clientY - originY,
				dt,
				event.pointerType
			);
			if (event.pointerType !== 'touch') ensureLoop();
		}

		function onScroll() {
			const now = performance.now();
			const dt = scrollStamp === 0 ? 0 : (now - scrollStamp) / 1000;
			const changed = noteScroll(envInput, window.scrollY || 0, dt);
			if (changed) scrollStamp = now;
			refreshOrigin();
			invalidateAndPaint();
		}

		refreshSurfaces = invalidateAndPaint;
		refreshOrigin();

		const unsubscribe = subscribeSnowSession(applySnapshot);
		const unsubscribeManual = subscribeManual(() => {
			ensureLoop();
			if (!frame && !reduced) renderAll();
		});
		const unsubscribeObservation = subscribeObservation(() => {
			ensureLoop();
		});
		const observer = new MutationObserver(onTheme);
		observer.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ['data-theme']
		});
		const resizeObserver = new ResizeObserver(() => invalidateAndPaint());
		resizeObserver.observe(host);
		motion.addEventListener('change', onMotion);
		document.addEventListener('visibilitychange', onVisibility);
		window.addEventListener('pointermove', onPointerMove, { passive: true });
		window.addEventListener('scroll', onScroll, { passive: true });
		window.addEventListener('pageshow', onVisibility);
		window.visualViewport?.addEventListener('scroll', onScroll);
		window.visualViewport?.addEventListener('resize', invalidateAndPaint);

		surfaces.invalidate();
		ensureLoop();

		return () => {
			alive = false;
			refreshSurfaces = null;
			stop();
			unsubscribe();
			unsubscribeManual();
			unsubscribeObservation();
			observer.disconnect();
			resizeObserver.disconnect();
			motion.removeEventListener('change', onMotion);
			document.removeEventListener('visibilitychange', onVisibility);
			window.removeEventListener('pointermove', onPointerMove);
			window.removeEventListener('scroll', onScroll);
			window.removeEventListener('pageshow', onVisibility);
			window.visualViewport?.removeEventListener('scroll', onScroll);
			window.visualViewport?.removeEventListener('resize', invalidateAndPaint);
		};
	});
</script>

<div class="snow-layer" inert aria-hidden="true">
	<canvas
		bind:this={canvas}
		class="snow-canvas"
		data-mode="auto"
		data-scene="clear"
		data-motion="run"
	></canvas>
	<canvas bind:this={glassCanvas} class="glass-canvas" data-glass="off"></canvas>
</div>

<style>
	.snow-layer {
		position: fixed;
		inset: 0;
		z-index: 12;
		overflow: hidden;
		contain: paint;
		pointer-events: none;
	}

	.snow-canvas,
	.glass-canvas {
		position: absolute;
		inset: 0;
		display: block;
		width: 100%;
		height: 100%;
		image-rendering: pixelated;
		image-rendering: crisp-edges;
	}

	.glass-canvas[data-glass='off'] {
		visibility: hidden;
	}

	@media (prefers-reduced-motion: reduce) {
		.snow-canvas,
		.glass-canvas {
			visibility: hidden;
		}
	}
</style>
