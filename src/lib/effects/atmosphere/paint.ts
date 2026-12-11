import type { ThemeId } from '$lib/theme/themes';
import { isLightAppearance } from '$lib/theme/themes';
import type { FogField, HeatField } from './field';

export function paintFog(
	ctx: CanvasRenderingContext2D,
	field: FogField,
	strength: number,
	theme: ThemeId
) {
	if (strength <= 0.02) return;
	const light = isLightAppearance(theme);
	const rgb = light ? '92, 108, 120' : '176, 190, 204';
	for (const wisp of field.wisps) {
		const x = Math.round((wisp.x + wisp.disturbX) / 4) * 4;
		const y = Math.round((wisp.y + wisp.disturbY) / 4) * 4;
		ctx.fillStyle = `rgba(${rgb},${Math.min(0.16, wisp.alpha * strength)})`;
		ctx.fillRect(x, y, wisp.w, wisp.h);
	}
}

export function paintHeat(
	ctx: CanvasRenderingContext2D,
	field: HeatField,
	strength: number,
	width: number,
	height: number
) {
	if (strength <= 0.02) return;
	const band = Math.min(0.07, 0.045 * strength);
	ctx.fillStyle = `rgba(196,112,42,${band})`;
	for (let i = 0; i < 4; i++) {
		const y = Math.round(height - 10 - i * 8);
		ctx.fillRect(0, y, width, 2);
	}
	for (const mote of field.motes) {
		ctx.fillStyle = `rgba(214,164,92,${Math.min(0.1, 0.06 * strength)})`;
		ctx.fillRect(Math.round(mote.x / 2) * 2, Math.round(mote.y / 2) * 2, mote.w, mote.h);
	}
	for (const column of field.columns) {
		const shift = Math.floor(column.phase) % 2 === 0 ? 0 : 2;
		const x = Math.round(column.x + shift);
		const y = Math.round(column.y);
		ctx.fillStyle = `rgba(232,168,74,${Math.min(0.22, 0.16 * strength)})`;
		ctx.fillRect(x, y, 2, 10);
		ctx.fillRect(x + (shift === 0 ? 2 : -2), y + 12, 2, 6);
	}
}

export function paintStormShelf(ctx: CanvasRenderingContext2D, strength: number, width: number) {
	if (strength <= 0.02) return;
	ctx.fillStyle = `rgba(18,26,44,${Math.min(0.16, 0.1 * strength)})`;
	ctx.fillRect(0, 0, width, 28);
	ctx.fillStyle = `rgba(28,36,58,${Math.min(0.1, 0.06 * strength)})`;
	ctx.fillRect(0, 28, width, 8);
}

/** A stepped bolt in the upper sky. The wash stays faint so the page does not strobe. */
export function paintBolt(
	ctx: CanvasRenderingContext2D,
	alpha: number,
	width: number,
	height: number,
	seed: number
) {
	if (alpha <= 0.004) return;
	ctx.fillStyle = `rgba(228,234,214,${Math.min(0.06, alpha * 0.35)})`;
	ctx.fillRect(0, 0, width, Math.round(height * 0.42));
	ctx.fillStyle = `rgba(244,246,236,${Math.min(0.85, alpha * 4)})`;
	let x = Math.round((width * (0.2 + (seed % 50) / 100)) / 2) * 2;
	let y = 8;
	const bottom = Math.round(height * 0.38);
	let step = 0;
	while (y < bottom) {
		ctx.fillRect(x, y, 2, 4);
		y += 4;
		step += 1;
		if (step % 2 === 0) x += ((seed + step) % 5) - 2 === 0 ? -2 : 2;
	}
}
