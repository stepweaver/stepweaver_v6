<script lang="ts">
	import BlockBody from '$lib/components/writing/BlockBody.svelte';
	import LambdaText from '$lib/components/site/LambdaText.svelte';
	import { formatWritingDate } from '$lib/writing/entries';
	import { coverImageGuard } from '$lib/writing/cover-image-guard';
	import { coverImageSrc } from '$lib/writing/rich-text';

	let { data } = $props();

	const cover = $derived(coverImageSrc(data.post.cover));
	const coverAlt = $derived(cover ? `Editorial image for ${data.post.title}` : '');
	let coverFailed = $state(false);
	const showCover = $derived(Boolean(cover) && !coverFailed);
</script>

<article class="article">
	<p class="back">
		<a href="/writing">← Writing</a>
	</p>
	<header class="article-header">
		<p class="dateline">
			<a href="/about">Stephen Weaver</a> · {formatWritingDate(data.post.date)}
			{#if data.post.updated && data.post.updated !== data.post.date}
				· Updated {formatWritingDate(data.post.updated)}
			{/if}
		</p>
		<h1><LambdaText text={data.post.title} /></h1>
		{#if data.post.excerpt}
			<p class="dek">{data.post.excerpt}</p>
		{/if}
		{#if data.post.tags.length > 0}
			<ul class="article-tags">
				{#each data.post.tags as tag (tag)}
					<li>
						<a href={`/writing?tag=${encodeURIComponent(tag)}`}>#<LambdaText text={tag} /></a>
					</li>
				{/each}
			</ul>
		{/if}
	</header>
	{#if showCover}
		<figure class="cover">
			<img
				use:coverImageGuard={() => {
					coverFailed = true;
				}}
				src={cover}
				alt={coverAlt}
				loading="lazy"
				decoding="async"
				referrerpolicy="no-referrer"
				onerror={() => {
					coverFailed = true;
				}}
			/>
		</figure>
	{/if}
	{#if data.blocksUnavailable}
		<p class="unavailable" role="status">
			The article text is temporarily unavailable. The title above is still the published note.
		</p>
	{:else}
		<BlockBody blocks={data.blocks} />
	{/if}
</article>

<style>
	.article {
		max-inline-size: 48rem;
		margin-inline: auto;
		padding: var(--page-top-space, var(--space-lg)) var(--space-md) var(--space-2xl);
	}

	.back {
		margin-bottom: var(--space-xl);
	}

	.back a,
	.dateline,
	.article-tags a {
		font-family: var(--font-family-ocr);
		letter-spacing: var(--letter-spacing-wide);
	}

	.back a,
	.article-tags a {
		font-size: var(--font-size-xs);
		line-height: 1rem;
		letter-spacing: 0.025em;
		text-transform: uppercase;
	}

	.back a {
		color: var(--neon);
		letter-spacing: var(--letter-spacing-wide);
	}

	.article-header {
		margin-bottom: var(--space-xl);
	}

	.cover {
		margin: 0 0 var(--space-xl);
	}

	.cover img {
		display: block;
		inline-size: 100%;
		max-inline-size: 100%;
		block-size: auto;
		background: color-mix(in oklab, var(--border) 18%, var(--canvas));
	}

	.dateline {
		color: var(--text-meta);
		font-size: var(--font-size-xs);
		line-height: 1rem;
	}

	.dateline a {
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}

	h1 {
		margin-top: 0.75rem;
		color: var(--text);
		font-size: clamp(1.35rem, 8.25vw - 0.3rem, 3rem);
		line-height: 1.25;
		text-wrap: balance;
	}

	.dek,
	.unavailable {
		color: var(--text-secondary);
	}

	.dek {
		max-inline-size: 42rem;
		margin-top: var(--space-md);
		font-size: var(--font-size-base);
		line-height: 1.625;
	}

	.article-tags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: var(--space-md);
	}

	.article-tags a {
		border: 1px solid color-mix(in oklab, var(--border) 40%, transparent);
		padding: 0.25rem 0.5rem;
		color: var(--text-secondary);
		transition:
			color var(--duration) var(--ease),
			border-color var(--duration) var(--ease);
	}

	@media (hover: hover) {
		.article-tags a:hover {
			border-color: var(--neon);
			color: var(--neon);
		}
	}

	@media (min-width: 40rem) {
		.article {
			padding: var(--space-3xl) var(--space-lg) var(--space-2xl);
		}
	}
</style>
