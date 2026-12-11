import type { ThemeId } from '$lib/theme/themes';
import { isLightAppearance } from '$lib/theme/themes';
import {
	ACCUMULATION_STEP_PX,
	COLUMN_PX,
	type HeightField,
	type SnowWorld,
	type SpriteKind
} from './simulation';

/**
 * One CSS pixel per canvas pixel. `image-rendering: pixelated` upscales that
 * grid on high-DPR displays, which keeps the sprites blocky and the backing
 * store smaller than a 1.5× or 2× buffer.
 */
export const MAX_DPR = 1;

export type Rgb = { r: number; g: number; b: number };

export type SnowPalette = {
	highlight: Rgb;
	body: Rgb;
	shadow: Rgb;
};

const DARK_SNOW: SnowPalette = {
	highlight: { r: 244, g: 248, b: 255 },
	body: { r: 198, g: 214, b: 230 },
	shadow: { r: 86, g: 122, b: 162 }
};

const LIGHT_SNOW: SnowPalette = {
	highlight: { r: 255, g: 255, b: 255 },
	body: { r: 176, g: 198, b: 218 },
	shadow: { r: 42, g: 68, b: 102 }
};

type Mask = readonly (readonly number[])[];

const PIXEL: readonly Mask[] = [[[1]]];
const CLUSTER: readonly Mask[] = [
	[
		[1, 1],
		[1, 0]
	],
	[
		[1, 0],
		[0, 1]
	],
	[
		[1, 1],
		[0, 1]
	],
	[
		[0, 1],
		[1, 1]
	]
];
const CROSS: readonly Mask[] = [
	[
		[0, 1, 0],
		[1, 1, 1],
		[0, 1, 0]
	],
	[
		[1, 0, 1],
		[0, 1, 0],
		[1, 0, 1]
	],
	[
		[0, 1, 0],
		[1, 1, 1],
		[0, 1, 0],
		[0, 1, 0]
	]
];
const CRYSTAL: readonly Mask[] = [
	[
		[0, 1, 0],
		[1, 1, 1],
		[1, 1, 1],
		[0, 1, 0]
	],
	[
		[1, 0, 1],
		[0, 1, 0],
		[1, 1, 1],
		[0, 1, 0],
		[1, 0, 1]
	]
];

export function canvasScale(devicePixelRatio: number): number {
	if (!Number.isFinite(devicePixelRatio) || devicePixelRatio <= 0) return 1;
	return Math.min(1, MAX_DPR);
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

/** Winter highlight. Snow does not borrow the circuit sprite color. */
export function snowTint(theme: ThemeId): Rgb {
	return snowPalette(theme).highlight;
}

export function snowPalette(theme: ThemeId): SnowPalette {
	return isLightAppearance(theme) ? LIGHT_SNOW : DARK_SNOW;
}

/** Integer pixel steps. A bank stays invisible until a full 4px increment has landed. */
export function steppedHeight(height: number): number {
	if (!Number.isFinite(height) || height < ACCUMULATION_STEP_PX) return 0;
	return Math.floor(height / ACCUMULATION_STEP_PX) * ACCUMULATION_STEP_PX;
}

export function spriteMask(kind: SpriteKind, variant: number): Mask {
	const bank =
		kind === 'pixel' ? PIXEL : kind === 'cluster' ? CLUSTER : kind === 'cross' ? CROSS : CRYSTAL;
	const index = Number.isFinite(variant) ? Math.abs(Math.floor(variant)) % bank.length : 0;
	return bank[index] ?? PIXEL[0];
}

/** Jagged crest inside a 4px column. The stored height is unchanged. */
export function snowCap(column: number): { insetLeft: number; insetRight: number; raise: number } {
	const kind = ((column * 13 + 5) >>> 0) % 6;
	if (kind === 0) return { insetLeft: 0, insetRight: 2, raise: 0 };
	if (kind === 1) return { insetLeft: 2, insetRight: 0, raise: 4 };
	if (kind === 2) return { insetLeft: 0, insetRight: 0, raise: 4 };
	if (kind === 3) return { insetLeft: 1, insetRight: 1, raise: 2 };
	if (kind === 4) return { insetLeft: 0, insetRight: 1, raise: 4 };
	return { insetLeft: 1, insetRight: 0, raise: 0 };
}

export function renderSnow(
	ctx: CanvasRenderingContext2D,
	world: SnowWorld,
	palette: SnowPalette,
	scale: number
) {
	const pixel = Number.isFinite(scale) && scale > 0 ? scale : 1;
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
	ctx.imageSmoothingEnabled = false;
	paintSnow(ctx, world, palette, pixel);
}

/** Draws drifts and flakes without clearing. The atmosphere frame clears once. */
export function paintSnow(
	ctx: CanvasRenderingContext2D,
	world: SnowWorld,
	palette: SnowPalette,
	pixel: number
) {
	paintField(ctx, world.ground, palette, pixel);
	for (const surface of world.surfaces) paintField(ctx, surface, palette, pixel);
	paintFlakes(ctx, world, palette, pixel);
}

function spriteCell(kind: SpriteKind, pixel: number): number {
	const base = kind === 'pixel' ? 3 : kind === 'cluster' ? 4 : kind === 'cross' ? 5 : 7;
	return Math.max(2, Math.round(base * pixel));
}

function paintFlakes(
	ctx: CanvasRenderingContext2D,
	world: SnowWorld,
	palette: SnowPalette,
	pixel: number
) {
	const lightGround = palette.shadow.r < 80;
	const far = rgba(lightGround ? palette.shadow : palette.body, lightGround ? 0.72 : 0.55);
	const mid = rgba(lightGround ? palette.shadow : palette.highlight, lightGround ? 0.88 : 0.82);
	const near = rgba(lightGround ? palette.body : palette.highlight, 0.96);
	for (const flake of world.flakes) {
		if (!flake.active || !Number.isFinite(flake.x) || !Number.isFinite(flake.y)) continue;
		ctx.fillStyle = flake.depth < 0.35 ? far : flake.depth < 0.75 ? mid : near;
		const originX = Math.round(flake.x * pixel);
		const originY = Math.round(flake.y * pixel);
		const mask = spriteMask(flake.kind, flake.variant);
		const cell = spriteCell(flake.kind, pixel);
		for (let row = 0; row < mask.length; row++) {
			const line = mask[row];
			if (!line) continue;
			for (let col = 0; col < line.length; col++) {
				if (!line[col]) continue;
				ctx.fillRect(originX + col * cell, originY + row * cell, cell, cell);
			}
		}
	}
}

function paintField(
	ctx: CanvasRenderingContext2D,
	field: HeightField,
	palette: SnowPalette,
	pixel: number
) {
	const deep = rgba(palette.shadow, 0.55);
	const shadow = rgba(palette.shadow, 0.92);
	const body = rgba(palette.body, 0.94);
	const shade = rgba(palette.highlight, 0.55);
	const highlight = rgba(palette.highlight, 1);
	const unit = Math.max(1, Math.round(pixel));
	for (let pass = 0; pass < 5; pass++) {
		ctx.fillStyle =
			pass === 0 ? deep : pass === 1 ? shadow : pass === 2 ? body : pass === 3 ? shade : highlight;
		for (let i = 0; i < field.columns.length; i++) {
			const height = steppedHeight(field.columns[i] ?? 0);
			if (height <= 0) continue;
			const remaining = field.width - i * COLUMN_PX;
			const column = Math.max(1, Math.round(Math.min(COLUMN_PX, remaining) * pixel));
			const x = Math.round((field.originX + i * COLUMN_PX) * pixel);
			const y = Math.round((field.baselineY - height) * pixel);
			const drawn = Math.max(unit, Math.round(height * pixel));
			if (pass === 0) {
				ctx.fillRect(x + unit * 2, y + unit * 4, Math.max(unit, column - unit), drawn);
				continue;
			}
			if (pass === 1) {
				ctx.fillRect(x + unit, y + unit * 2, column, Math.max(unit, drawn - unit));
				continue;
			}
			if (pass === 2) {
				ctx.fillRect(x, y, column, drawn);
				const shoulder = ((i * 17) >>> 0) % 4;
				if (shoulder === 1 && drawn > unit * 8) {
					ctx.fillRect(x - unit, y + unit * 4, unit, Math.max(unit, drawn - unit * 8));
				}
				continue;
			}
			if (pass === 3) {
				const band = Math.max(unit * 2, Math.round(drawn * 0.34));
				ctx.fillRect(x, y, column, band);
				continue;
			}
			const cap = snowCap(i);
			const insetLeft = Math.min(column - unit, Math.round(cap.insetLeft * pixel));
			const insetRight = Math.min(column - unit - insetLeft, Math.round(cap.insetRight * pixel));
			const topWidth = Math.max(unit, column - insetLeft - insetRight);
			const raise = Math.round(cap.raise * pixel);
			ctx.fillRect(x + insetLeft, y - raise, topWidth, Math.max(unit, unit * 2));
			if (raise > 0 && topWidth > unit * 2) {
				ctx.fillRect(
					x + insetLeft + unit,
					y - raise - unit,
					Math.max(unit, topWidth - unit * 2),
					unit
				);
			}
		}
	}
}

function rgba(color: Rgb, alpha: number): string {
	return `rgba(${color.r},${color.g},${color.b},${alpha})`;
}
