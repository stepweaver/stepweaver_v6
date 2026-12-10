<script lang="ts">
	import { onMount } from 'svelte';
	import {
		hideSnow,
		pauseSnow,
		readSnowSession,
		resumeSnow,
		subscribeSnowSession
	} from '$lib/effects/snow/session';
	import type { SnowMode } from '$lib/effects/snow/types';

	let mode = $state<SnowMode>(readSnowSession().mode);

	onMount(() => subscribeSnowSession((snapshot) => (mode = snapshot.mode)));

	function togglePause() {
		if (mode === 'off') resumeSnow();
		else pauseSnow();
	}
</script>

<div class="snow-controls">
	<button type="button" aria-pressed={mode === 'off'} onclick={togglePause}>
		{mode === 'off' ? 'Resume snow' : 'Pause snow'}
	</button>
	<button type="button" onclick={hideSnow}>Hide snow</button>
</div>

<style>
	.snow-controls {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
	}

	button {
		border: 1px solid var(--border-muted);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-size: var(--font-size-xs, 0.75rem);
		line-height: 1.2;
		padding: 0.35rem 0.5rem;
		min-block-size: 2.25rem;
	}

	button:focus-visible {
		outline: 2px solid var(--neon);
		outline-offset: 2px;
	}
</style>
