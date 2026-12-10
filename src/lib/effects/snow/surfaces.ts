import type { SurfaceRect } from './simulation';

/**
 * Surface rectangles are measured only after navigation, resize, scroll, or
 * another explicit invalidation. The animation frame reuses the last list.
 */
export function createSurfaceCache() {
	let dirty = true;
	let rects: SurfaceRect[] = [];

	return {
		invalidate() {
			dirty = true;
		},
		isDirty() {
			return dirty;
		},
		read(measure: () => readonly SurfaceRect[]): readonly SurfaceRect[] {
			if (!dirty) return rects;
			const measured = measure();
			rects = measured.length === rects.length ? rects : [];
			for (let i = 0; i < measured.length; i++) {
				const next = measured[i];
				if (!next) continue;
				const slot = rects[i];
				if (slot) {
					slot.key = next.key;
					slot.x = next.x;
					slot.y = next.y;
					slot.width = next.width;
				} else {
					rects.push({ key: next.key, x: next.x, y: next.y, width: next.width });
				}
			}
			if (rects.length > measured.length) rects.length = measured.length;
			dirty = false;
			return rects;
		}
	};
}
