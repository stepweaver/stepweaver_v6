// A one-shot acknowledgment of native activation, not a loading/success signal.
// Keep the selector in sync with styles/signal-feedback.css.
const CONTROL = 'button, a.action-link, a.nav-link, a.mobile-link, a.site-logo, summary';
const EXCLUDED = ":disabled, [aria-disabled='true'], .backdrop, [data-signal-feedback='off']";
const DURATION_MS = 240;

export function installSignalFeedback(): () => void {
	const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
	const bursts = new WeakMap<Element, Animation>();

	function acknowledge(event: MouseEvent) {
		if (!event.isTrusted || event.button !== 0 || !(event.target instanceof Element)) return;

		const control = event.target.closest(CONTROL);
		if (!control || control.matches(EXCLUDED) || typeof control.animate !== 'function') return;

		// Cancel only our previous effect, never component-owned animations.
		bursts.get(control)?.cancel();

		const styles = getComputedStyle(control);
		const neon = styles.getPropertyValue('--neon').trim();
		const accent = styles.getPropertyValue('--accent').trim();
		const danger = styles.getPropertyValue('--danger').trim();
		const glow = `inset 0 0 0 2px ${neon}, 0 0 8px ${neon}`;

		// Reduced motion gets a steady acknowledgment, without shifting color channels.
		const frames: Keyframe[] = motion.matches
			? [{ boxShadow: glow }, { boxShadow: glow }]
			: [
					{ offset: 0, boxShadow: glow, textShadow: `1px 0 ${danger}, -1px 0 ${accent}` },
					{
						offset: 0.3,
						boxShadow: glow,
						textShadow: `-1px 0 ${danger}, 1px 0 ${accent}`
					},
					{ offset: 0.6, boxShadow: glow, textShadow: 'none' },
					{ offset: 1 }
				];

		const burst = control.animate(frames, {
			duration: motion.matches ? 160 : DURATION_MS,
			easing: 'ease-out'
		});
		burst.id = 'signal-feedback';
		bursts.set(control, burst);
	}

	// Capture observes the original click before a component can remove its control.
	// Never prevent default, stop propagation, synthesize clicks, or delay navigation.
	document.addEventListener('click', acknowledge, { capture: true, passive: true });
	return () => document.removeEventListener('click', acknowledge, true);
}
