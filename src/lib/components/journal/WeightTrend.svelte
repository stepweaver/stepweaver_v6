<script lang="ts">
	import type { WeightTrendPoint } from '$lib/journal/weight';

	let { points }: { points: WeightTrendPoint[] } = $props();

	const low = $derived(Math.min(0, ...points.map((point) => point.changeLbs)));
	const high = $derived(Math.max(0, ...points.map((point) => point.changeLbs)));
	const span = $derived(Math.max(1, high - low));

	function y(change: number): number {
		return 12 + ((high - change) / span) * 96;
	}

	function x(index: number): number {
		return 12 + (index / Math.max(1, points.length - 1)) * 296;
	}

	const line = $derived(
		points.map((point, index) => `${x(index)},${y(point.changeLbs)}`).join(' ')
	);

	function signed(change: number): string {
		return `${change > 0 ? '+' : ''}${change.toFixed(1)} lb`;
	}
</script>

{#if points.length >= 2}
	<section class="weight-trend" aria-labelledby="weight-trend-heading">
		<h2 id="weight-trend-heading">Weight trend</h2>
		<p>Change from the first published weigh-in. Negative values are weight lost.</p>
		<svg
			viewBox="0 0 320 120"
			role="img"
			aria-label="Monthly weight change relative to baseline"
		>
			<line x1="12" x2="308" y1={y(0)} y2={y(0)} stroke="var(--border-muted)" />
			<polyline
				points={line}
				fill="none"
				stroke="var(--neon)"
				stroke-width="2"
				vector-effect="non-scaling-stroke"
			/>
			{#each points as point, index (index)}
				<circle cx={x(index)} cy={y(point.changeLbs)} r="2.5" fill="var(--neon)">
					<title>{point.month}: {signed(point.changeLbs)}</title>
				</circle>
			{/each}
		</svg>
		<div class="endpoints">
			<span>Start · 0 lb</span>
			<span>{points.at(-1)?.month} · {signed(points.at(-1)?.changeLbs ?? 0)}</span>
		</div>
		<details>
			<summary>Monthly weight changes</summary>
			<ul>
				{#each points.slice(1) as point (point.month)}
					<li>{point.month}: {signed(point.changeLbs)}</li>
				{/each}
			</ul>
		</details>
	</section>
{/if}

<style>
	.weight-trend {
		margin-top: var(--space-xl);
		min-inline-size: 0;
	}

	h2 {
		font-size: var(--font-size-2xl);
		line-height: var(--line-height-tight);
		color: var(--text);
	}

	p,
	.endpoints,
	details {
		color: var(--text-secondary);
		font-size: var(--font-size-sm);
	}

	p {
		margin-top: var(--space-xs);
	}

	svg {
		display: block;
		inline-size: 100%;
		max-inline-size: 36rem;
		margin-top: var(--space-md);
	}

	.endpoints {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: var(--space-xs);
		max-inline-size: 36rem;
		font-variant-numeric: tabular-nums;
	}

	details {
		margin-top: var(--space-sm);
	}

	summary {
		cursor: pointer;
	}
</style>
