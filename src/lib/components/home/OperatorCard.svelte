<script lang="ts">
	import { onMount } from 'svelte';
	import MatrixLink from '$lib/components/home/MatrixLink.svelte';
	import LambdaText from '$lib/components/site/LambdaText.svelte';
	import ActionLink from '$lib/components/ui/ActionLink.svelte';
	import { identity, OPERATOR_CHAPTER, OPERATOR_TAGS } from '$lib/data/identity';
	import { currentTheme } from '$lib/theme/apply-theme';

	let skynet = $state(false);

	onMount(() => {
		const sync = () => {
			skynet = currentTheme() === 'skynet';
		};
		sync();
		const observer = new MutationObserver(sync);
		observer.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ['data-theme']
		});
		return () => observer.disconnect();
	});
</script>

<section class="operator-card" data-snow-surface="operator-card" aria-label="Operator profile">
	<header class="hero-copy">
		<div class="profile-line">
			<p class="label eyebrow"><LambdaText text={identity.positioning.eyebrow} /></p>
			<p class="label"><span class="id-label">Profile ID</span> HMFIC-01</p>
		</div>
		<div class="identity-copy">
			<h1>{identity.name}</h1>
			<p class="role">{identity.title}</p>
		</div>
		<div class="portrait" class:skynet>
			<img
				src={skynet ? '/images/skynet-portrait.webp' : identity.portrait}
				alt={skynet ? 'λstepweaver Skynet endoskeleton' : 'Stephen Weaver'}
				width={skynet ? 640 : 1024}
				height={skynet ? 640 : 1536}
				fetchpriority="high"
				decoding="async"
			/>
		</div>
	</header>

	<div class="intro">
		<p class="lede">{identity.positioning.lede}</p>
		<p>{identity.positioning.strength}</p>
		<p>{identity.positioning.motivation}</p>

		<div class="actions">
			<ActionLink href="/terminal" label="Open Terminal" variant="primary" />
			<ActionLink href={identity.links.resume} label="Résumé" />
		</div>
		<nav class="find" aria-label="Explore">
			<a href="/writing">Writing</a>
			<a href={identity.links.about}>About</a>
			<a href={identity.links.contact}>Contact</a>
		</nav>
	</div>

	<div class="details">
		<dl class="profile-details">
			<div class="location">
				<dt class="label">Location</dt>
				<dd>{identity.location}</dd>
			</div>
			<div>
				<dt class="label">Availability</dt>
				<dd><a href={identity.links.resume}>Open to work</a></dd>
			</div>
			<div class="chapter">
				<dt class="label">Current chapter</dt>
				<dd><a href="/field-journal">{OPERATOR_CHAPTER}</a></dd>
			</div>
		</dl>

		<ul class="tags">
			{#each OPERATOR_TAGS as tag (tag.label)}
				<li>
					{#if 'href' in tag}
						<a href={tag.href}>{tag.label}</a>
					{:else}
						{tag.label}
					{/if}
				</li>
			{/each}
		</ul>

		<MatrixLink />
	</div>
</section>

<style>
	.operator-card {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-lg);
		align-items: start;
	}

	.hero-copy {
		grid-column: 1 / -1;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-sm);
		align-items: start;
	}

	.identity-copy {
		min-inline-size: 0;
	}

	.profile-line {
		grid-column: 1 / -1;
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: baseline;
		gap: var(--space-xs);
	}

	.label,
	.find {
		color: var(--text-label);
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		letter-spacing: var(--letter-spacing-wide);
		text-transform: uppercase;
	}

	.eyebrow,
	.role,
	.details a {
		color: var(--neon);
	}

	h1 {
		margin-block: 0 var(--space-xs);
		font-size: clamp(1.75rem, 8.75vw, 3.75rem);
		line-height: var(--line-height-tight);
		text-transform: uppercase;
		overflow-wrap: anywhere;
	}

	.role {
		font-size: clamp(var(--font-size-sm), 4.15vw, var(--font-size-xl));
		line-height: var(--line-height-snug);
		text-wrap: balance;
	}

	.intro {
		max-inline-size: 66ch;
		color: var(--text-secondary);
		text-wrap: pretty;
	}

	.lede {
		color: var(--text);
		font-size: var(--font-size-lg);
		line-height: var(--line-height-snug);
	}

	.intro p + p {
		margin-block-start: var(--space-sm);
	}

	.actions,
	.find,
	.tags {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
	}

	.actions {
		gap: var(--space-sm);
		margin-block-start: var(--space-lg);
	}

	.find {
		column-gap: var(--space-lg);
		margin-block-start: var(--space-xs);
		color: var(--text-secondary);
	}

	.details {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-sm);
	}

	.profile-details {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-sm) var(--space-md);
	}

	.portrait {
		display: block;
		inline-size: min(100%, 10rem);
		aspect-ratio: 4 / 5;
		overflow: hidden;
	}

	.portrait img {
		display: block;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
		object-position: center top;
		transform: scale(1.65);
		transform-origin: 43% top;
	}

	.portrait.skynet {
		aspect-ratio: 1;
	}

	.portrait.skynet img {
		object-position: center;
		transform: none;
	}

	.chapter {
		grid-column: 1 / -1;
	}

	.location dd,
	a {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--touch-target);
		overflow-wrap: anywhere;
	}

	a {
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}

	.find a:hover,
	.details a:hover {
		color: var(--accent);
	}

	.tags {
		color: var(--text-secondary);
		font-size: clamp(var(--font-size-xs), 3.75vw, var(--font-size-sm));
	}

	.tags li + li::before {
		content: '·' / '';
		margin-inline: 0.45em;
		color: var(--text-label);
	}

	@media (width < 30rem) {
		.profile-details {
			grid-template-columns: minmax(0, 3fr) minmax(0, 4fr);
		}
	}

	@media (width < 24rem) {
		.id-label {
			display: none;
		}

		.tags li + li::before {
			margin-inline: 0.25em;
		}
	}

	@media (width >= 64rem) {
		.hero-copy {
			grid-template-columns: minmax(0, 1fr) 10rem;
			column-gap: var(--space-lg);
		}

		.operator-card {
			grid-template-columns: minmax(0, 1.65fr) minmax(22rem, 1fr);
			column-gap: var(--space-2xl);
			row-gap: var(--space-xl);
		}

		.intro {
			font-size: var(--font-size-lg);
		}

		.lede {
			font-size: var(--font-size-xl);
		}
	}
</style>
