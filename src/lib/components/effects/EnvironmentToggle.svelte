<script lang="ts">
	import SignalLabel from '$lib/components/ui/SignalLabel.svelte';
	import SignalLayers from '$lib/components/ui/SignalLayers.svelte';
	import { onMount } from 'svelte';
	import {
		environmentControlPressed,
		readEnvironmentPreference,
		subscribeEnvironment
	} from '$lib/effects/environment';
	import { setEnvironmentalEffects } from '$lib/effects/snow/session';

	let { variant = 'header' }: { variant?: 'header' | 'menu' } = $props();

	let enabled = $state(false);
	let ready = $state(false);
	const headerLabel = $derived(ready ? (enabled ? 'Effects on' : 'Effects off') : 'Effects');

	onMount(() => {
		const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
		const sync = () => {
			enabled = environmentControlPressed(motion.matches, readEnvironmentPreference());
			ready = true;
		};
		sync();
		const unsubscribe = subscribeEnvironment(sync);
		motion.addEventListener('change', sync);
		return () => {
			unsubscribe();
			motion.removeEventListener('change', sync);
		};
	});

	function toggle() {
		setEnvironmentalEffects(!enabled);
	}
</script>

{#if variant === 'menu'}
	<div class="menu-effects">
		<span>Effects</span>
		<button
			type="button"
			aria-label="Environmental effects"
			aria-pressed={enabled}
			disabled={!ready}
			onclick={toggle}
		>
			<SignalLabel text={ready ? (enabled ? 'On' : 'Off') : 'Off'} />
			<SignalLayers />
		</button>
	</div>
{:else}
	<button
		type="button"
		class="effects-toggle"
		aria-label="Environmental effects"
		aria-pressed={enabled}
		disabled={!ready}
		onclick={toggle}
	>
		<SignalLabel text={headerLabel} />
		<SignalLayers />
	</button>
{/if}

<style>
	.effects-toggle,
	.menu-effects button {
		position: relative;
		border: 1px solid var(--border-muted);
		background: transparent;
		color: var(--text-muted);
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		line-height: 1.2;
		padding: 0.35rem 0.5rem;
		white-space: nowrap;
	}

	.effects-toggle[aria-pressed='true'],
	.menu-effects button[aria-pressed='true'] {
		color: var(--neon);
		border-style: solid;
	}

	.effects-toggle[aria-pressed='false'],
	.menu-effects button[aria-pressed='false'] {
		border-style: dashed;
	}

	.effects-toggle:disabled,
	.menu-effects button:disabled {
		opacity: 0.5;
	}

	.menu-effects {
		display: grid;
		gap: var(--space-xs);
		margin-block-start: var(--space-md);
	}

	.menu-effects > span {
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		letter-spacing: var(--letter-spacing-wide);
		text-transform: uppercase;
		color: var(--neon);
	}

	.menu-effects button {
		justify-self: start;
		min-block-size: 2.25rem;
		min-inline-size: 4.5rem;
	}
</style>
