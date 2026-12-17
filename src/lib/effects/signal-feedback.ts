// A one-shot acknowledgment of native activation, not a loading/success signal.
// Keep the selector in sync with styles/signal-feedback.css.
const CONTROL = 'button, a.action-link, a.nav-link, a.mobile-link, a.site-logo, summary';
const TEXT_LINK = 'a.nav-link, a.mobile-link, a.site-logo';
const EXCLUDED = ":disabled, [aria-disabled='true'], .backdrop, [data-signal-feedback='off']";
const ACQUIRE_MS = 340;
const ACTIVATE_MS = 480;
const STEADY_MS = 160;
const PHOSPHOR_MS = 820;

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

	// Navigation stays edgeless on hover; its text still loses channel alignment.
	const textOnly = phase === 'acquire' && control.matches(TEXT_LINK);
	const edge = (boxShadow: string) => (textOnly ? {} : { boxShadow });
	const distance = phase === 'activate' ? 4 : 2;
	const split = (x: number, y: number) =>
		`${x}px ${y}px ${mix(danger, 85)}, ${-x}px ${-y}px ${mix(accent, 85)}`;
	const tear = (x: number) =>
		`inset 0 0 0 1px ${neon}, ${x}px 0 0 ${mix(accent, 60)}, ${-x}px 0 0 ${mix(danger, 55)}, 0 0 18px ${mix(neon, 55)}`;

	// Hard cuts, not a smooth wobble: the CRT briefly loses channel alignment.
	// Only paint properties change; no moving/resizing the real control.
	return [
		{ offset: 0, ...edge(glow), textShadow: split(distance, 0), easing: 'steps(1, end)' },
		{
			offset: 0.18,
			...edge(tear(distance)),
			textShadow: split(-distance, 1),
			easing: 'steps(1, end)'
		},
		{
			offset: 0.34,
			...edge(tear(-distance)),
			textShadow: split(distance, -1),
			easing: 'steps(1, end)'
		},
		{ offset: 0.52, ...edge(glow), textShadow: split(-1, 0), easing: 'ease-out' },
		{ offset: 0.72, ...edge(glow), textShadow: 'none', easing: 'ease-out' },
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

function circuitFrames(): Keyframe[] {
	return [
		{ offset: 0, backgroundSize: '0% 2px, 2px 0%, 0% 2px, 2px 0%', opacity: 0.9 },
		{ offset: 0.2, backgroundSize: '100% 2px, 2px 0%, 0% 2px, 2px 0%', opacity: 1 },
		{ offset: 0.4, backgroundSize: '100% 2px, 2px 100%, 0% 2px, 2px 0%', opacity: 1 },
		{ offset: 0.6, backgroundSize: '100% 2px, 2px 100%, 100% 2px, 2px 0%', opacity: 1 },
		{ offset: 0.78, backgroundSize: '100% 2px, 2px 100%, 100% 2px, 2px 100%', opacity: 0.85 },
		{ offset: 1, backgroundSize: '100% 2px, 2px 100%, 100% 2px, 2px 100%', opacity: 0 }
	];
}

function ghostFrames(phase: SignalPhase): Keyframe[] {
	const shift = phase === 'activate' ? 6 : 3;
	// Only the clipped decorative glyph layer moves. The original remains in flow.
	return [
		{
			offset: 0,
			clipPath: 'inset(8% 0 62% 0)',
			transform: `translateX(-${shift}px)`,
			opacity: 0.8,
			easing: 'steps(1, end)'
		},
		{
			offset: 0.13,
			clipPath: 'inset(48% 0 10% 0)',
			transform: `translateX(${shift}px)`,
			opacity: 0.9,
			easing: 'steps(1, end)'
		},
		{
			offset: 0.25,
			clipPath: 'inset(25% 0 43% 0)',
			transform: 'translateX(-2px)',
			opacity: 0.7,
			easing: 'steps(1, end)'
		},
		{
			offset: 0.42,
			clipPath: 'inset(0)',
			transform: 'translateX(1px)',
			opacity: 0.25,
			easing: 'ease-out'
		},
		{
			offset: 0.65,
			clipPath: 'inset(0)',
			transform: 'translateX(1px)',
			opacity: 0.12,
			easing: 'ease-out'
		},
		{ offset: 1, clipPath: 'inset(0)', transform: 'translateX(1px)', opacity: 0 }
	];
}

function phosphorFrames(): Keyframe[] {
	return [
		{ offset: 0, opacity: 0 },
		{ offset: 0.28, opacity: 0.7 },
		{ offset: 0.58, opacity: 0.42 },
		{ offset: 1, opacity: 0 }
	];
}

// Two short corruption exposures: heavy noise, partial recovery, then clean text.
// Keep the real text present (and legible underneath) throughout.
const LABEL_RECOVERY: Keyframe[] = [
	{ offset: 0, opacity: 0.35, easing: 'steps(1, end)' },
	{ offset: 0.38, opacity: 0.7, easing: 'ease-out' },
	{ offset: 0.75, opacity: 1 },
	{ offset: 1, opacity: 1 }
];
const HEAVY_EXPOSURE: Keyframe[] = [
	{ offset: 0, opacity: 0.95, easing: 'steps(1, end)' },
	{ offset: 0.38, opacity: 0 },
	{ offset: 1, opacity: 0 }
];
const LIGHT_EXPOSURE: Keyframe[] = [
	{ offset: 0, opacity: 0, easing: 'steps(1, end)' },
	{ offset: 0.38, opacity: 0.8, easing: 'ease-out' },
	{ offset: 0.75, opacity: 0 },
	{ offset: 1, opacity: 0 }
];

function addEffect(
	animations: Animation[],
	element: Element | null,
	id: string,
	frames: Keyframe[],
	duration: number,
	easing = 'linear'
) {
	if (!element || typeof element.animate !== 'function') return;
	const animation = element.animate(frames, { duration, easing });
	animation.id = id;
	animations.push(animation);
}

function richFeedback(
	control: Element,
	phase: SignalPhase,
	duration: number,
	animations: Animation[]
) {
	const activate = phase === 'activate';
	addEffect(
		animations,
		control.querySelector(':scope > [data-signal-scan]'),
		'signal-scan',
		scanFrames(),
		duration,
		'steps(6, end)'
	);
	addEffect(
		animations,
		control.querySelector(':scope > [data-signal-circuit]'),
		'signal-circuit',
		circuitFrames(),
		duration
	);

	if (activate) {
		addEffect(
			animations,
			control.querySelector(':scope > [data-signal-phosphor]'),
			'signal-phosphor',
			phosphorFrames(),
			PHOSPHOR_MS
		);
	}

	for (const label of control.querySelectorAll('[data-signal-label]')) {
		// For responsive variants the hidden label must not animate.
		if (label.getClientRects().length === 0) continue;
		addEffect(
			animations,
			label.querySelector('[data-signal-ghost]'),
			'signal-ghost',
			ghostFrames(phase),
			activate ? PHOSPHOR_MS : duration
		);
		if (activate) {
			const exposure = 220;
			addEffect(
				animations,
				label.querySelector('[data-signal-original]'),
				'signal-label-recovery',
				LABEL_RECOVERY,
				exposure
			);
			addEffect(
				animations,
				label.querySelector("[data-signal-scramble='heavy']"),
				'signal-scramble-heavy',
				HEAVY_EXPOSURE,
				exposure
			);
			addEffect(
				animations,
				label.querySelector("[data-signal-scramble='light']"),
				'signal-scramble-light',
				LIGHT_EXPOSURE,
				exposure
			);
		}
	}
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
		if (!reduced) richFeedback(control, phase, duration, animations);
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
