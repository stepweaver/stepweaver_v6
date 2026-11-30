/**
 * Drop a broken editorial image after hydration.
 * Native load errors can fire before Svelte attaches onerror; this catches both.
 */
export function coverImageGuard(
	node: HTMLImageElement,
	onBroken: () => void
): { destroy: () => void } {
	const dropIfBroken = () => {
		if (node.complete && node.naturalWidth === 0) onBroken();
	};
	dropIfBroken();
	node.addEventListener('error', dropIfBroken);
	return {
		destroy() {
			node.removeEventListener('error', dropIfBroken);
		}
	};
}
