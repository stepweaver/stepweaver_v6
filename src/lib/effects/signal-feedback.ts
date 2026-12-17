// A one-shot acknowledgment of native activation, not a loading/success signal.
// Keep the selector in sync with styles/signal-feedback.css.
const CONTROL = 'button, a.action-link, a.nav-link, a.mobile-link, a.site-logo, summary';
const EXCLUDED = ":disabled, [aria-disabled='true'], .backdrop, [data-signal-feedback='off']";
const ACQUIRE_MS = 340;
const ACTIVATE_MS = 480;
const STEADY_MS = 160;

type SignalPhase = 'acquire' | 'activate';

function mix(color: string, strength: number): string {
	return `color-mix(in oklch, ${color} ${strength}%, transparent)`;
}

function signalFrames(control: Element, phase: SignalPhase, reduced: boolean): Keyframe[] {
	const styles = getComputedStyle(control);
	const neon = styles.getPropertyValue('--neon').trim();
	const accent = styles.getPropertyValue('--accent').trim();
	const danger = styles.getPropertyValue('--danger').trim();
	const glow = `inset 0 0 0 2px ${neon}, 0 0 10px ${mix(neon, 65)}, 0 0 22px ${mix(neon, 25)}`;

	if (reduced) return [{ boxShadow: glow }, { boxShadow: glow }];

	const distance = phase === 'activate' ? 4 : 2;
	const split = (x: number, y: number) =>
		`${x}px ${y}px ${mix(danger, 85)}, ${-x}px ${-y}px ${mix(accent, 85)}`;
	const tear = (x: number) =>
		`inset 0 0 0 1px ${neon}, ${x}px 0 0 ${mix(accent, 60)}, ${-x}px 0 0 ${mix(danger, 55)}, 0 0 18px ${mix(neon, 55)}`;

	// Hard cuts, not a smooth wobble: the CRT briefly loses channel alignment.
	// Only paint properties change; no moving/resizing the real control.
	return [
		{ offset: 0, boxShadow: glow, textShadow: split(distance, 0), easing: 'steps(1, end)' },
		{
			offset: 0.18,
			boxShadow: tear(distance),
			textShadow: split(-distance, 1),
			easing: 'steps(1, end)'
		},
		{
			offset: 0.34,
			boxShadow: tear(-distance),
			textShadow: split(distance, -1),
			easing: 'steps(1, end)'
		},
		{ offset: 0.52, boxShadow: glow, textShadow: split(-1, 0), easing: 'ease-out' },
		{ offset: 0.72, boxShadow: glow, textShadow: 'none', easing: 'ease-out' },
		{ offset: 1 }
	];
}

function scanFrames(): Keyframe[] {
	// A clipped band travels down a stationary decorative layer.
	return [
		{ offset: 0, clipPath: 'inset(0 0 86% 0)', opacity: 0.65 },
		{ offset: 0.34, clipPath: 'inset(32% 0 47% 0)', opacity: 1 },
		{ offset: 0.68, clipPath: 'inset(70% 0 8% 0)', opacity: 0.8 },
		{ offset: 0.85, clipPath: 'inset(95% 0 0 0)', opacity: 0.5 },
		{ offset: 1, opacity: 0 }
	];
}

export function installSignalFeedback(): () => void {
	const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
	const bursts = new Map<Element, Animation[]>();

	function stopBursts() {
		for (const animations of bursts.values()) {
			for (const animation of animations) animation.cancel();
		}
		bursts.clear();
	}

	function findControl(target: EventTarget | null): Element | null {
		if (!(target instanceof Element)) return null;
		const control = target.closest(CONTROL);
		return control && !control.matches(EXCLUDED) ? control : null;
	}

	function play(control: Element, phase: SignalPhase) {
		if (typeof control.animate !== 'function') return;
		const reduced = motion.matches;
		if (phase === 'acquire' && reduced) return;

		// Cancel only our previous effects, never component-owned animations.
		for (const animation of bursts.get(control) ?? []) animation.cancel();

		const duration = reduced ? STEADY_MS : phase === 'activate' ? ACTIVATE_MS : ACQUIRE_MS;
		const burst = control.animate(signalFrames(control, phase, reduced), {
			duration,
			easing: 'linear'
		});
		burst.id = phase === 'activate' ? 'signal-feedback' : 'signal-acquire';

		const animations = [burst];
		const scan = control.querySelector(':scope > [data-signal-scan]');
		if (!reduced && scan && typeof scan.animate === 'function') {
			const sweep = scan.animate(scanFrames(), { duration, easing: 'steps(6, end)' });
			sweep.id = 'signal-scan';
			animations.push(sweep);
		}
		bursts.set(control, animations);

		// The registry only retains controls while a burst is running.
		void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
			if (bursts.get(control) === animations) bursts.delete(control);
		});
	}

	function acquire(event: PointerEvent) {
		if (!event.isTrusted || event.pointerType === 'touch' || event.buttons !== 0) return;
		const control = findControl(event.target);
		if (!control || (event.relatedTarget instanceof Node && control.contains(event.relatedTarget)))
			return;
		// Don't interrupt a click burst when focus or a pointer returns to its target.
		if (bursts.get(control)?.some((animation) => animation.id === 'signal-feedback')) return;
		play(control, 'acquire');
	}

	function acknowledge(event: MouseEvent) {
		if (!event.isTrusted || event.button !== 0) return;
		const control = findControl(event.target);
		if (control) play(control, 'activate');
	}

	// Capture observes the original click before a component can remove its control.
	// Never prevent default, stop propagation, synthesize clicks, or delay navigation.
	document.addEventListener('pointerover', acquire, { capture: true, passive: true });
	document.addEventListener('click', acknowledge, { capture: true, passive: true });
	motion.addEventListener('change', stopBursts);
	return () => {
		document.removeEventListener('pointerover', acquire, true);
		document.removeEventListener('click', acknowledge, true);
		motion.removeEventListener('change', stopBursts);
		stopBursts();
	};
}
