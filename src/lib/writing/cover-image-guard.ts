import type { Attachment } from 'svelte/attachments';

/**
 * An attachment avoids the inline event handlers Svelte emits for use: actions
 * and onerror on server-rendered images. Catch failures before hydration too.
 */
export function coverImageGuard(onBroken: () => void): Attachment<HTMLImageElement> {
	return (node) => {
		node.addEventListener('error', onBroken);
		if (node.complete && node.naturalWidth === 0) onBroken();
		return () => node.removeEventListener('error', onBroken);
	};
}
