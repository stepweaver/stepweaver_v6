/** Deterministic unit hash. The same integer always returns the same value in [0, 1). */
export function hash01(n: number): number {
	let x = Math.imul(n | 0, 0x45d9f3b);
	x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
	return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
