<script lang="ts">
	import { SITE_ORIGIN } from '$lib/seo/origin';
	import LambdaText from '$lib/components/site/LambdaText.svelte';
	import { formatWritingDate } from '$lib/writing/entries';
	import { coverImageGuard } from '$lib/writing/cover-image-guard';
	import { coverImageSrc } from '$lib/writing/rich-text';
	import { normalizeTag as tagKey } from '$lib/writing/slug';

	let { data } = $props();

	function pageHref(page: number, tag: string | null) {
		const parts: string[] = [];
		if (tag) parts.push(`tag=${encodeURIComponent(tag)}`);
		if (page > 1) parts.push(`page=${page}`);
		return parts.length ? `/writing?${parts.join('&')}` : '/writing';
	}

	const activeTag = $derived(data.tag ? tagKey(data.tag) : '');
	let failedCovers = $state<Record<string, true>>({});

	function thumbSrc(post: { slug: string; cover: string }) {
		if (failedCovers[post.slug]) return undefined;
		return coverImageSrc(post.cover);
	}

	function markCoverFailed(slug: string) {
		failedCovers = { ...failedCovers, [slug]: true };
	}
</script>

<svelte:head>
	<link
		rel="alternate"
		type="application/rss+xml"
		title="λstepweaver writing"
		href={`${SITE_ORIGIN}/writing/rss.xml`}
	/>
</svelte:head>

<div class="writing">
	<header class="intro">
		<p class="kicker">// WRITING</p>
		<h1>Notes from the work.</h1>
		<p class="lede">
			A working notebook: systems, integrations, automation, and the decisions that sit around them.
		</p>
		<p class="feed">
			<a href="/writing/rss.xml" data-sveltekit-reload>RSS</a>
			<a href="/field-journal">Field Journal</a>
		</p>
	</header>

	{#if data.status === 'unconfigured'}
		<p class="notice" role="status">
			The writing source is not configured for this app. Published notes are not listed here, and
			this is not an empty archive.
		</p>
	{:else if data.status === 'unavailable'}
		<p class="notice" role="status">
			Writing is temporarily unavailable. This is not an empty archive.
		</p>
	{:else}
		{#if data.stale}
			<p class="stale" role="status">
				Showing the last copy received. Notion did not answer the latest request.
			</p>
		{/if}
		{#if data.tags.length > 0}
			<nav class="tags" aria-label="Tags">
				<a
					class="tag"
					class:tag-active={!activeTag}
					class:tag-idle={Boolean(activeTag)}
					aria-current={!activeTag ? 'page' : undefined}
					href="/writing"
				>
					All
				</a>
				{#each data.tags as tag (tag)}
					<a
						class="tag"
						class:tag-active={tagKey(tag) === activeTag}
						class:tag-idle={tagKey(tag) !== activeTag}
						aria-current={tagKey(tag) === activeTag ? 'page' : undefined}
						href={pageHref(1, tag)}
					>
						<LambdaText text={tag} />
					</a>
				{/each}
			</nav>
		{/if}

		{#if data.items.length === 0}
			<p class="empty">
				{data.tag ? 'No published notes use that tag.' : 'No notes are published yet.'}
			</p>
		{:else}
			<ul class="posts">
				{#each data.items as post, index (post.slug)}
					{@const thumb = thumbSrc(post)}
					<li class:has-thumb={Boolean(thumb)}>
						{#if thumb}
							<a class="thumb" href={`/writing/${post.slug}`} tabindex="-1" aria-hidden="true">
								<img
									use:coverImageGuard={() => markCoverFailed(post.slug)}
									src={thumb}
									alt=""
									loading={index < 2 ? 'eager' : 'lazy'}
									decoding="async"
									referrerpolicy="no-referrer"
									onerror={() => markCoverFailed(post.slug)}
								/>
							</a>
						{/if}
						<div class="post-copy">
							<p class="post-date">
								{formatWritingDate(post.date)}
							</p>
							<h2 class="post-title">
								<a href={`/writing/${post.slug}`}><LambdaText text={post.title} /></a>
							</h2>
							{#if post.excerpt}
								<p class="excerpt">{post.excerpt}</p>
							{/if}
							{#if post.tags.length > 0}
								<p class="post-tags">
									{#each post.tags as tag, index (tag)}
										{#if index > 0}<span aria-hidden="true"> · </span>{/if}<LambdaText text={tag} />
									{/each}
								</p>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}

		{#if data.pages > 1}
			<nav class="pager" aria-label="Pagination">
				{#if data.page > 1}
					<a href={pageHref(data.page - 1, data.tag)}>Previous</a>
				{/if}
				<p>Page {data.page} of {data.pages}</p>
				{#if data.page < data.pages}
					<a href={pageHref(data.page + 1, data.tag)}>Next</a>
				{/if}
			</nav>
		{/if}
	{/if}
</div>

<style>
	.writing {
		max-inline-size: 48rem;
		margin-inline: auto;
		padding: var(--page-top-space, var(--space-3xl)) var(--page-gutter) var(--space-2xl);
	}

	.intro {
		margin-bottom: var(--space-xl);
	}

	.kicker,
	.feed a,
	.tag,
	.post-date {
		font-family: var(--font-family-ocr);
	}

	.kicker {
		margin-bottom: 0.5rem;
		color: var(--neon);
		font-size: var(--font-size-sm);
		line-height: 1.25rem;
		letter-spacing: var(--letter-spacing-wide);
	}

	h1,
	.post-title {
		color: var(--text);
	}

	h1 {
		font-size: var(--font-size-3xl);
		line-height: 2.25rem;
	}

	.lede,
	.notice,
	.empty,
	.excerpt {
		color: var(--text-secondary);
		font-size: var(--font-size-sm);
		line-height: 1.625;
	}

	.lede {
		max-inline-size: 42rem;
		margin-top: var(--space-md);
	}

	.feed {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-md);
		margin-block-start: var(--space-sm);
	}

	.feed a {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--touch-target);
		text-decoration: underline;
		text-underline-offset: 0.2em;
		color: var(--neon);
		font-size: var(--font-size-xs);
		line-height: 1rem;
		letter-spacing: 0.025em;
	}

	.notice {
		border-block-start: 1px solid var(--border-muted);
		padding-block-start: var(--space-md);
	}

	.stale {
		margin-bottom: var(--space-md);
		color: var(--text-meta);
		font-size: var(--font-size-sm);
		line-height: 1.25rem;
	}

	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: var(--space-lg);
	}

	.tag {
		border-block-end: 1px solid transparent;
		display: inline-flex;
		align-items: center;
		min-block-size: var(--touch-target);
		padding-inline: 0.25rem;
		font-size: var(--font-size-xs);
		line-height: 1rem;
		letter-spacing: 0.025em;
		text-transform: uppercase;
	}

	.tag-active {
		border-color: var(--neon);
		color: var(--neon);
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}

	.tag-idle {
		color: var(--text-meta);
	}

	.posts {
		min-inline-size: 0;
	}

	.posts > li {
		padding-block: var(--space-md);
		min-inline-size: 0;
	}

	.posts > li + li {
		border-top: 1px solid color-mix(in oklab, var(--border) 25%, transparent);
	}

	.posts > li.has-thumb {
		display: grid;
		gap: 0.85rem;
		align-items: start;
	}

	.thumb {
		display: block;
		overflow: hidden;
		inline-size: 100%;
		max-inline-size: 11rem;
		aspect-ratio: 16 / 9;
		background: color-mix(in oklab, var(--border) 18%, var(--canvas));
	}

	.thumb img {
		display: block;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
	}

	.post-copy {
		min-inline-size: 0;
	}

	.post-date {
		color: var(--text-meta);
		font-size: var(--font-size-xs);
		line-height: 1.5;
		letter-spacing: var(--letter-spacing-wide);
	}

	.post-title {
		margin-top: 0.25rem;
		font-size: var(--font-size-xl);
		line-height: 1.75rem;
	}

	.post-title a {
		transition: color var(--duration) var(--ease);
	}

	.excerpt {
		display: -webkit-box;
		margin-top: 0.5rem;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
	}

	.post-tags {
		margin-top: 0.75rem;
		color: var(--text-meta);
		font-size: var(--font-size-xs);
		line-height: 1rem;
	}

	.pager {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		margin-top: var(--space-lg);
		font-size: var(--font-size-sm);
		line-height: 1.25rem;
	}

	.pager a {
		color: var(--neon);
	}

	.pager p {
		color: var(--text-meta);
	}

	@media (hover: hover) {
		.post-title a:hover {
			color: var(--neon);
		}
	}

	@media (min-width: 40rem) {
		h1 {
			font-size: 2.25rem;
			line-height: 2.5rem;
		}

		.posts > li.has-thumb {
			grid-template-columns: 11rem minmax(0, 1fr);
			gap: 1.25rem;
		}
	}
</style>
