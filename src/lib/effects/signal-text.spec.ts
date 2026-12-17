import { describe, expect, it } from 'vitest';
import { scrambleSignalText } from './signal-text';

describe('signal text corruption', () => {
	it('recovers deterministically and preserves length and punctuation', () => {
		const label = 'Open Terminal / Ctrl+K';
		const heavy = scrambleSignalText(label, 'heavy');
		const light = scrambleSignalText(label, 'light');
		expect(heavy).toBe(scrambleSignalText(label, 'heavy'));
		expect(light).toBe(scrambleSignalText(label, 'light'));
		expect(heavy).not.toBe(label);
		expect(light).not.toBe(label);
		const original = Array.from(label);
		const distance = (value: string) =>
			Array.from(value).filter((glyph, index) => glyph !== original[index]).length;
		expect(distance(heavy)).toBeGreaterThan(distance(light));
		expect(Array.from(heavy)).toHaveLength(Array.from(label).length);
		expect(Array.from(light)).toHaveLength(Array.from(label).length);
		for (const [index, glyph] of Array.from(label).entries()) {
			if (/^[^\p{L}\p{N}]$/u.test(glyph)) {
				expect(Array.from(heavy)[index]).toBe(glyph);
				expect(Array.from(light)[index]).toBe(glyph);
			}
		}
	});

	it('handles short, Unicode and punctuation-only labels', () => {
		for (const stage of ['heavy', 'light'] as const) {
			expect(scrambleSignalText('λ', stage)).not.toBe('λ');
			expect(scrambleSignalText('λ', stage)).toHaveLength(1);
			expect(scrambleSignalText('± / +', stage)).toBe('± / +');
			expect(scrambleSignalText('', stage)).toBe('');
		}
	});
});
