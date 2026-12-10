<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { onMount } from 'svelte';
	import { renderSnow, snowCanvasSize, snowPalette } from '$lib/effects/snow/render';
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
	import { snowForces } from '$lib/effects/snow/weather';
	import { currentTheme } from '$lib/theme/apply-theme';
	import type { ThemeId } from '$lib/theme/themes';

	let canvas = $state<HTMLCanvasElement>();
	let refreshSurfaces: (() => void) | null = null;

	afterNavigate(() => {
		refreshSurfaces?.();
	});

	onMount(() => {
		const canvasEl = canvas;
		const layer = canvasEl?.parentElement;
		if (!canvasEl || !layer) return;
		const node: HTMLCanvasElement = canvasEl;
		const host: HTMLElement = layer;

		const world = createSnowWorld(host.clientWidth || 1, host.clientHeight || 1);
		const surfaces = createSurfaceCache();
		const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
		const measured: SurfaceRect[] = [];
		let surfaceNodes: HTMLElement[] = [];
		let theme: ThemeId = currentTheme();
		let reduced = motion.matches;
		let snapshot: SnowSessionSnapshot = readSnowSession();
		let seenClear = snapshot.clearGeneration;
		let alive = true;
		let frame = 0;
		let lastTime = 0;
		let scale = 1;
		let viewWidth = 0;
		let viewHeight = 0;
		let slowFrames = 0;
		let paintStride = 1;
		let framesSincePaint = 0;
		const ctx = node.getContext('2d');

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

		function resizeCanvas(width: number, height: number) {
			const size = snowCanvasSize(width, height, window.devicePixelRatio || 1);
			scale = size.scale;
			if (node.width !== size.width || node.height !== size.height) {
				node.width = size.width;
				node.height = size.height;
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
				resizeCanvas(width, height);
				surfaces.invalidate();
			}
			if (surfaces.isDirty()) {
				collectSurfaces();
				syncSurfaces(world, surfaces.read(measureSurfaces));
			}
			return { width, height };
		}

		function paint() {
			if (!ensureLayout() || !ctx) return;
			renderSnow(ctx, world, snowPalette(theme), scale);
		}

		function clearCanvas() {
			if (!ctx) return;
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			ctx.clearRect(0, 0, node.width, node.height);
		}

		function mark() {
			node.dataset.mode = snapshot.mode;
			node.dataset.motion = reduced ? 'reduced' : document.hidden ? 'hidden' : 'run';
			node.dataset.quality = paintStride > 1 ? 'reduced' : 'full';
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
			const forces = snowForces(snapshot.mode, snapshot.weather, box.width < MOBILE_VIEWPORT_PX);
			stepSnow(world, dt, forces);
			framesSincePaint += 1;
			if (framesSincePaint >= paintStride && ctx) {
				renderSnow(ctx, world, snowPalette(theme), scale);
				framesSincePaint = 0;
				mark();
			}
			if (snowIsSettled(world, forces)) {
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
			if (!frame) paint();
		}

		function onTheme() {
			const next = currentTheme();
			if (next === theme) return;
			theme = next;
			if (reduced || frame) return;
			if (snowHasBody(world)) paint();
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
			if (!frame && !reduced) paint();
		}

		refreshSurfaces = invalidateAndPaint;

		const unsubscribe = subscribeSnowSession(applySnapshot);
		const observer = new MutationObserver(onTheme);
		observer.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ['data-theme']
		});
		const resizeObserver = new ResizeObserver(() => invalidateAndPaint());
		resizeObserver.observe(host);
		motion.addEventListener('change', onMotion);
		document.addEventListener('visibilitychange', onVisibility);
		window.addEventListener('scroll', invalidateAndPaint, { passive: true });
		window.addEventListener('pageshow', onVisibility);
		window.visualViewport?.addEventListener('scroll', invalidateAndPaint);
		window.visualViewport?.addEventListener('resize', invalidateAndPaint);

		surfaces.invalidate();
		ensureLoop();

		return () => {
			alive = false;
			refreshSurfaces = null;
			stop();
			unsubscribe();
			observer.disconnect();
			resizeObserver.disconnect();
			motion.removeEventListener('change', onMotion);
			document.removeEventListener('visibilitychange', onVisibility);
			window.removeEventListener('scroll', invalidateAndPaint);
			window.removeEventListener('pageshow', onVisibility);
			window.visualViewport?.removeEventListener('scroll', invalidateAndPaint);
			window.visualViewport?.removeEventListener('resize', invalidateAndPaint);
		};
	});
</script>

<div class="snow-layer" inert aria-hidden="true">
	<canvas bind:this={canvas} class="snow-canvas" data-mode="auto" data-motion="run"></canvas>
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

	.snow-canvas {
		display: block;
		width: 100%;
		height: 100%;
		image-rendering: pixelated;
		image-rendering: crisp-edges;
	}

	@media (prefers-reduced-motion: reduce) {
		.snow-canvas {
			visibility: hidden;
		}
	}
</style>
