import { describe, expect, it } from 'vitest';
import {
	createEnvInput,
	decayEnvInput,
	notePointer,
	noteScroll,
	SCROLL_JUMP_PX,
	writeEnvForces,
	createEnvForces
} from './state';

describe('pointer velocity and force decay', () => {
	it('ignores a stationary pointer and lets a swipe decay to nothing', () => {
		const state = createEnvInput();
		notePointer(state, 10, 20, 0, 'mouse');
		expect(state.strength).toBe(0);
		notePointer(state, 10, 20, 0.05, 'mouse');
		expect(state.strength).toBe(0);
		expect(state.stillSeconds).toBe(0);

		notePointer(state, 120, 20, 0.1, 'mouse');
		expect(state.strength).toBeGreaterThan(0.4);
		expect(state.dirX).toBeGreaterThan(0.9);
		expect(state.brush).toBe(true);
		expect(state.vx).toBeGreaterThan(0);
		const peaked = state.strength;

		notePointer(state, 120, 20, 0.05, 'mouse');
		expect(state.strength).toBe(peaked);
		expect(state.vx).toBe(0);
		expect(state.dirX).toBeGreaterThan(0.9);

		decayEnvInput(state, 0.2);
		expect(state.strength).toBeLessThan(peaked);
		expect(state.strength).toBeGreaterThan(0);
		expect(state.stillSeconds).toBeGreaterThan(0.15);
		decayEnvInput(state, 1);
		expect(state.strength).toBe(0);
		expect(state.vx).toBe(0);

		const touch = createEnvInput();
		notePointer(touch, 0, 0, 0, 'touch');
		notePointer(touch, 200, 40, 0.05, 'touch');
		expect(touch.brush).toBe(false);
		expect(touch.strength).toBe(0);
	});

	it('clamps a fast pointer instead of storing an unbounded velocity', () => {
		const state = createEnvInput();
		notePointer(state, 0, 0, 0, 'pen');
		notePointer(state, 5000, 0, 0.05, 'pen');
		expect(state.brush).toBe(true);
		expect(state.vx).toBeLessThanOrEqual(2400);
		expect(state.strength).toBeLessThanOrEqual(1);
		const forces = writeEnvForces(state, createEnvForces());
		expect(forces.pointerStrength).toBe(state.strength);
		expect(forces.brush).toBe(true);
	});
});

describe('scroll-induced turbulence', () => {
	it('builds a bounded force from scroll speed and drops a navigation jump', () => {
		const state = createEnvInput();
		expect(noteScroll(state, 0, 0)).toBe(true);
		expect(state.scrollStrength).toBe(0);
		expect(noteScroll(state, 0, 0.05)).toBe(false);

		noteScroll(state, 4, 0.05);
		const gentle = Math.abs(state.scrollStrength);
		expect(gentle).toBeGreaterThan(0);
		expect(gentle).toBeLessThan(0.4);

		noteScroll(state, 4 + 90, 0.016);
		expect(state.scrollStrength).toBeGreaterThan(gentle);
		expect(state.scrollStrength).toBeLessThanOrEqual(1);

		const peaked = state.scrollStrength;
		noteScroll(state, state.scrollY - SCROLL_JUMP_PX - 20, 0.016);
		expect(state.scrollStrength).toBe(peaked);

		noteScroll(state, state.scrollY - 80, 0.02);
		expect(state.scrollStrength).toBeLessThan(0);

		decayEnvInput(state, 1.2);
		expect(state.scrollStrength).toBe(0);
	});
});
