<script lang="ts">
	import { page } from '$app/state';
	import ActionLink from '$lib/components/ui/ActionLink.svelte';
	import { serviceContactHref } from '$lib/data/service-offers';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const offer = $derived(data.offer);
	const contactHref = $derived(serviceContactHref(offer, page.url.searchParams));
</script>

<article class="service">
	<header>
		<a class="back" href="/services">All services</a>
		<p class="kicker">{offer.title}</p>
		<h1>{offer.headline}</h1>
		<p class="lede">{offer.intro}</p>
		<ActionLink href={contactHref} label="Discuss your business" variant="primary" />
	</header>

	<section>
		<h2>How I can help</h2>
		<ul>
			{#each offer.outcomes as outcome (outcome)}
				<li>{outcome}</li>
			{/each}
		</ul>
	</section>

	<section>
		<h2>Start with a small project</h2>
		<p>{offer.pilot}</p>
		<p class="boundary">{offer.boundary}</p>
	</section>

	<section>
		<h2>Who you will work with</h2>
		<p>
			I'm Stephen Weaver, an independent business systems developer and systems integration
			consultant based in Granger, Indiana. I combine business analysis, integrations and software
			development to solve practical problems.
		</p>
		<a class="back" href="/about">About my background</a>
	</section>

	<section>
		<h2>Let's talk about your workflow.</h2>
		<p>{offer.question}</p>
		<ActionLink href={contactHref} label="Start a conversation" variant="primary" />
	</section>
</article>

<style>
	.service {
		display: grid;
		gap: var(--space-xl);
		max-inline-size: var(--content-width-narrow);
		margin-inline: auto;
		padding: var(--page-top-space, var(--space-3xl)) var(--page-gutter) var(--space-2xl);
	}
	header,
	section {
		display: grid;
		justify-items: start;
		gap: var(--space-md);
	}
	.back {
		color: var(--neon);
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	.kicker {
		font-family: var(--font-family-ocr);
		color: var(--neon);
	}
	h1 {
		font-size: clamp(2rem, 5vw, 3rem);
		line-height: 1.15;
		max-inline-size: 24ch;
	}
	h2 {
		font-size: var(--font-size-lg);
		color: var(--text);
	}
	p,
	li {
		color: var(--text-secondary);
		line-height: 1.6;
		max-inline-size: 65ch;
	}
	.lede {
		font-size: var(--font-size-base);
	}
	section {
		border-block-start: 1px solid var(--border-muted);
		padding-block-start: var(--space-lg);
	}
	ul {
		list-style: disc;
		padding-inline-start: 1.5rem;
		display: grid;
		gap: var(--space-sm);
	}
	.boundary {
		font-size: var(--font-size-sm);
	}
</style>
