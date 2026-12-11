import { COLUMN_PX } from '$lib/effects/snow/simulation';
import type { ThemeId } from '$lib/theme/themes';
import { isLightAppearance } from '$lib/theme/themes';
import type { RainWorld, Splash, WetField } from './simulation';

export type RainPalette = {
	far: string;
	mid: string;
	near: string;
	splash: string;
	wet: string;
	sheen: string;
};

const DARK_RAIN: RainPalette = {
	far: 'rgba(126,156,186,0.45)',
	mid: 'rgba(176,206,228,0.72)',
	near: 'rgba(214,232,246,0.92)',
	splash: 'rgba(232,242,255,0.9)',
	wet: 'rgba(150,186,214,0.34)',
	sheen: 'rgba(236,246,255,0.55)'
};

const LIGHT_RAIN: RainPalette = {
	far: 'rgba(48,78,112,0.38)',
	mid: 'rgba(28,58,96,0.62)',
	near: 'rgba(12,36,72,0.88)',
	splash: 'rgba(20,48,88,0.8)',
	wet: 'rgba(18,36,64,0.28)',
	sheen: 'rgba(255,255,255,0.45)'
};

export function rainPalette(theme: ThemeId): RainPalette {
	return isLightAppearance(theme) ? LIGHT_RAIN : DARK_RAIN;
}

export function paintRain(
	ctx: CanvasRenderingContext2D,
	world: RainWorld,
	palette: RainPalette,
	pixel: number
) {
	const unit = Math.max(1, Math.round(pixel));
	paintWet(ctx, world.ground, palette, unit);
	for (const surface of world.surfaces) paintWet(ctx, surface, palette, unit);
	for (const drop of world.drops) {
		if (!drop.active || !Number.isFinite(drop.x) || !Number.isFinite(drop.y)) continue;
		ctx.fillStyle =
			drop.depth < 0.35 ? palette.far : drop.depth < 0.75 ? palette.mid : palette.near;
		const cell = drop.depth > 0.75 ? unit * 2 : unit;
		let x = Math.round(drop.x * pixel);
		let y = Math.round(drop.y * pixel);
		const steps = Math.max(2, Math.round(drop.length));
		for (let i = 0; i < steps; i++) {
			ctx.fillRect(x, y, cell, cell);
			y += cell;
			if (i % 2 === 1) x += drop.lean * cell;
		}
	}
	for (const splash of world.splashes) paintSplash(ctx, splash, palette, unit);
}

function paintWet(
	ctx: CanvasRenderingContext2D,
	field: WetField,
	palette: RainPalette,
	unit: number
) {
	for (let i = 0; i < field.columns.length; i++) {
		const wet = field.columns[i] ?? 0;
		if (wet < 0.06) continue;
		const remaining = field.width - i * COLUMN_PX;
		const column = Math.max(unit, Math.round(Math.min(COLUMN_PX, remaining)));
		const x = Math.round(field.originX + i * COLUMN_PX);
		const depth = Math.max(unit, Math.round(unit + wet * 3));
		const y = Math.round(field.baselineY - depth);
		ctx.globalAlpha = Math.min(0.7, 0.25 + wet * 0.5);
		ctx.fillStyle = palette.wet;
		ctx.fillRect(x, y, column, depth);
		ctx.fillStyle = palette.sheen;
		ctx.fillRect(x, y, column, unit);
		ctx.globalAlpha = 1;
	}
}

function paintSplash(
	ctx: CanvasRenderingContext2D,
	splash: Splash,
	palette: RainPalette,
	unit: number
) {
	if (!splash.active) return;
	const progress = splash.life <= 0 ? 1 : Math.min(1, splash.age / splash.life);
	const reach = Math.max(unit, Math.round(splash.span * (0.4 + progress) * unit));
	const y = Math.round(splash.y) - unit;
	const x = Math.round(splash.x);
	ctx.globalAlpha = 1 - progress;
	ctx.fillStyle = palette.splash;
	ctx.fillRect(x - unit, y, unit, unit);
	ctx.fillRect(x + unit, y, unit, unit);
	ctx.fillRect(x, y - unit, unit, unit);
	if (reach > unit * 2) {
		ctx.fillRect(x - reach, y + unit, unit, unit);
		ctx.fillRect(x + reach, y + unit, unit, unit);
	}
	ctx.globalAlpha = 1;
}
