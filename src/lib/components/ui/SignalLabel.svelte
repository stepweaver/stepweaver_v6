<script lang="ts">
	import { scrambleSignalText } from '$lib/effects/signal-text';

	let { text }: { text: string } = $props();
</script>

<span data-signal-label="">
	<span data-signal-original="">{text}</span>
	<span data-signal-ghost="" data-signal-copy={text} aria-hidden="true"></span>
	<span
		data-signal-scramble="heavy"
		data-signal-copy={scrambleSignalText(text, 'heavy')}
		aria-hidden="true"
	></span>
	<span
		data-signal-scramble="light"
		data-signal-copy={scrambleSignalText(text, 'light')}
		aria-hidden="true"
	></span>
</span>
