// Deterministic visual corruption for decorative copies only. The real label
// never changes, and SSR/hydration produce the same glyphs.
const NOISE = '#?%+=*/01';

export function scrambleSignalText(text: string, stage: 'heavy' | 'light'): string {
	const glyphs = Array.from(text);
	const eligible = glyphs.flatMap((glyph, index) => (/^[\p{L}\p{N}]$/u.test(glyph) ? [index] : []));
	const stride = stage === 'heavy' ? 2 : 5;
	const offset = stage === 'heavy' ? 0 : 2;
	const candidates = eligible.filter((_, index) => index % stride === offset);
	if (candidates.length === 0 && eligible[0] !== undefined) candidates.push(eligible[0]);

	for (const index of candidates) {
		const glyph = glyphs[index];
		const code = glyph?.codePointAt(0) ?? 0;
		const replacement = (code + index * 7 + offset) % NOISE.length;
		glyphs[index] =
			NOISE[replacement] === glyph
				? (NOISE[(replacement + 1) % NOISE.length] ?? '#')
				: (NOISE[replacement] ?? '#');
	}
	return glyphs.join('');
}
