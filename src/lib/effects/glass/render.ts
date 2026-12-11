import type { ThemeId } from '$lib/theme/themes';
import { isLightAppearance } from '$lib/theme/themes';
import type { GlassWorld } from './simulation';

type Mask = readonly (readonly number[])[];

const MASKS: readonly Mask[] = [
	[[1]],
	[
		[1, 1],
		[1, 1]
	],
	[
		[0, 1, 0],
		[1, 1, 1],
		[1, 1, 1],
		[0, 1, 0]
	],
	[
		[0, 1, 1, 0],
		[1, 1, 1, 1],
		[1, 1, 1, 1],
		[1, 1, 1, 1],
		[0, 1, 1, 0]
	],
	[
		[0, 1, 1, 1, 0],
		[1, 1, 1, 1, 1],
		[1, 1, 1, 1, 1],
		[1, 1, 1, 1, 1],
		[0, 1, 1, 1, 0]
	]
];

export function paintGlass(
	ctx: CanvasRenderingContext2D,
	world: GlassWorld,
	theme: ThemeId,
	pixel: number
) {
	const unit = Math.max(1, Math.round(pixel));
	const light = isLightAppearance(theme);
	const body = light ? 'rgba(186,214,236,0.55)' : 'rgba(214,232,248,0.42)';
	const edge = light ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,255,0.72)';
	const trail = light ? 'rgba(170,198,220,0.4)' : 'rgba(200,220,236,0.32)';
	ctx.fillStyle = trail;
	for (const mark of world.trails) {
		if (!mark.active) continue;
		const x = Math.round(mark.x * pixel);
		const y = Math.round(mark.y * pixel);
		const h = Math.max(unit * 2, Math.round(mark.life * 8));
		ctx.globalAlpha = Math.max(0.15, mark.life);
		ctx.fillRect(x, y, unit, h);
		ctx.globalAlpha = 1;
	}
	for (const droplet of world.droplets) {
		if (!droplet.active) continue;
		const mask =
			MASKS[Math.min(MASKS.length - 1, Math.max(0, Math.round(droplet.r) - 1))] ?? MASKS[0];
		const originX = Math.round(droplet.x * pixel);
		const originY = Math.round(droplet.y * pixel);
		for (let row = 0; row < mask.length; row++) {
			const line = mask[row];
			if (!line) continue;
			for (let col = 0; col < line.length; col++) {
				if (!line[col]) continue;
				const highlight = row === 0 || col === 0;
				ctx.fillStyle = highlight ? edge : body;
				ctx.fillRect(originX + col * unit, originY + row * unit, unit, unit);
			}
		}
	}
}
