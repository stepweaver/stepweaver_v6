<script lang="ts">
	import { invalidate } from '$app/navigation';
	import OperatorCard from '$lib/components/home/OperatorCard.svelte';
	import WritingSection from '$lib/components/home/WritingSection.svelte';

	let { data } = $props();
	let refreshAttempts = $state(0);
	$effect(() => {
		if (!data.writingPending || refreshAttempts >= 3) return;
		const timer = setTimeout(() => {
			refreshAttempts += 1;
			void invalidate('app:home-writing');
		}, 4_000);
		return () => clearTimeout(timer);
	});
</script>

<div class="hero">
	<OperatorCard />
</div>

<WritingSection writing={data.writing} pending={data.writingPending && refreshAttempts < 3} />

<style>
	.hero {
		max-inline-size: var(--content-width-wide);
		margin-inline: auto;
		padding: clamp(var(--space-md), 4vw, var(--space-2xl)) var(--page-gutter)
			clamp(var(--space-xl), 5vw, var(--space-2xl));
	}
</style>
