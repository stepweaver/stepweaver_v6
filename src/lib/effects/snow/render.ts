import { spritePalette } from '$lib/effects/background-constants';
import type { ThemeId } from '$lib/theme/themes';
import { COLUMN_PX, type HeightField, type SnowWorld } from './simulation';

export const MAX_DPR = 1.5;

export function canvasScale(devicePixelRatio: number): number {
	if (!Number.isFinite(devicePixelRatio) || devicePixelRatio <= 1) return 1;
	return Math.min(devicePixelRatio, MAX_DPR);
}

export function snowCanvasSize(
	cssWidth: number,
	cssHeight: number,
	devicePixelRatio: number
): { width: number; height: number; scale: number } {
	const scale = canvasScale(devicePixelRatio);
	return {
		width: Math.max(1, Math.round(Math.max(0, cssWidth) * scale)),
		height: Math.max(1, Math.round(Math.max(0, cssHeight) * scale)),
		scale
	};
}

/** Highlight from the circuit sprite palette, so flakes follow the active theme. */
export function snowTint(theme: ThemeId): { r: number; g: number; b: number } {
	const color = spritePalette(theme)[0];
	if (!color) return { r: 190, g: 255, b: 215 };
	return { r: color.hr, g: color.hg, b: color.hb };
}

/** Integer pixel steps. Sub-pixel ramps stay empty until a flake has landed. */
export function steppedHeight(height: number): number {
	if (!Number.isFinite(height) || height < 1) return 0;
	return Math.max(2, Math.round(height / 2) * 2);
}

export function renderSnow(
	ctx: CanvasRenderingContext2D,
	world: SnowWorld,
	tint: { r: number; g: number; b: number },
	scale: number
) {
	const pixel = Number.isFinite(scale) && scale > 0 ? scale : 1;
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
	ctx.imageSmoothingEnabled = false;
	paintField(ctx, world.ground, tint, 0.78, pixel);
	for (const surface of world.surfaces) paintField(ctx, surface, tint, 0.86, pixel);
	for (const flake of world.flakes) {
		if (!flake.active || !Number.isFinite(flake.x) || !Number.isFinite(flake.y)) continue;
		const alpha = 0.38 + flake.depth * 0.52;
		ctx.fillStyle = `rgba(${tint.r},${tint.g},${tint.b},${alpha.toFixed(3)})`;
		const size = Math.max(1, Math.round(flake.size * pixel));
		ctx.fillRect(Math.round(flake.x * pixel), Math.round(flake.y * pixel), size, size);
	}
}

function paintField(
	ctx: CanvasRenderingContext2D,
	field: HeightField,
	tint: { r: number; g: number; b: number },
	alpha: number,
	pixel: number
) {
	ctx.fillStyle = `rgba(${tint.r},${tint.g},${tint.b},${alpha})`;
	const column = Math.max(1, Math.round(COLUMN_PX * pixel));
	for (let i = 0; i < field.columns.length; i++) {
		const height = steppedHeight(field.columns[i] ?? 0);
		if (height <= 0) continue;
		const x = Math.round((field.originX + i * COLUMN_PX) * pixel);
		const y = Math.round((field.baselineY - height) * pixel);
		const drawn = Math.max(1, Math.round(height * pixel));
		ctx.fillRect(x, y, column, drawn);
	}
}
