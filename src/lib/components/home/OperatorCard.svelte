<script lang="ts">
	import { onMount } from 'svelte';
	import MatrixLink from '$lib/components/home/MatrixLink.svelte';
	import { identity, OPERATOR_CHAPTER, OPERATOR_TAGS } from '$lib/data/identity';
	import { currentTheme } from '$lib/theme/apply-theme';
	import type { ThemeId } from '$lib/theme/themes';

	let theme = $state<ThemeId>('dark');
	let glitch = $state(false);
	let skipGlitch = true;
	const skynet = $derived(theme === 'skynet');

	onMount(() => {
		const sync = () => {
			theme = currentTheme();
		};
		sync();
		const observer = new MutationObserver(sync);
		observer.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ['data-theme']
		});
		return () => observer.disconnect();
	});

	$effect(() => {
		const appearance = theme;
		if (skipGlitch) {
			skipGlitch = false;
			return;
		}
		if (!appearance || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		glitch = true;
		const timer = window.setTimeout(() => {
			glitch = false;
		}, 480);
		return () => window.clearTimeout(timer);
	});
</script>

<section class="operator-card" data-snow-surface="operator-card" aria-label="Operator profile">
	<header class="card-top">
		<div>
			<p class="label">Profile</p>
			<h2>Stephen Weaver</h2>
		</div>
		<div>
			<p class="label">Profile ID</p>
			<p>HMFIC-01</p>
		</div>
	</header>

	<div class="portrait-row">
		<div class="portrait-bay" class:glitch>
			<img
				src={skynet ? '/images/pixarMe_terminator.png' : '/images/pixarMe-256.png'}
				alt="Stephen Weaver"
				width="256"
				height="256"
				decoding="async"
			/>
		</div>
		<div class="role">
			<p class="label">Role</p>
			<p>{identity.title}</p>
		</div>
		<div class="status">
			<p class="label">Availability</p>
			<a href="/resume">Open to work</a>
			<p class="meta">{identity.location}</p>
		</div>
	</div>

	<div class="chapter">
		<p class="label">Current chapter</p>
		<a href="/field-journal">{OPERATOR_CHAPTER}</a>
	</div>

	<p class="bio">
		I define what should exist, connect the moving parts, supervise implementation, and think
		through failure points before they become expensive.
	</p>

	<ul class="tags">
		{#each OPERATOR_TAGS as tag (tag)}
			<li>{tag}</li>
		{/each}
	</ul>

	<div class="matrix">
		<MatrixLink />
	</div>
</section>

<style>
	.operator-card {
		position: relative;
		display: grid;
		gap: var(--space-md);
		color: var(--text);
		padding-block: var(--space-md);
		border-block: 1px solid var(--border-muted);
		min-inline-size: 0;
	}

	.matrix {
		min-inline-size: 0;
	}

	.card-top,
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-md);
	}

	.portrait-row {
		display: grid;
		grid-template-columns: 7rem minmax(0, 1fr);
		gap: var(--space-sm) var(--space-md);
		align-items: start;
	}

	.portrait-bay {
		grid-column: 1;
		grid-row: 1 / span 2;
	}

	.role {
		grid-column: 2;
		grid-row: 1;
	}

	.status {
		grid-column: 2;
		grid-row: 2;
	}

	.card-top {
		align-items: flex-start;
		justify-content: space-between;
	}

	.card-top h2 {
		font-size: var(--font-size-2xl);
		line-height: var(--line-height-tight);
		color: var(--text);
	}

	.card-top > div:last-child p:last-child {
		color: var(--text-secondary);
		font-size: var(--font-size-sm);
	}

	h2,
	p,
	a,
	li {
		font-family: var(--font-family-ibm);
	}

	.label,
	.meta {
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		letter-spacing: var(--letter-spacing-wide);
		text-transform: uppercase;
	}

	.label {
		color: var(--text-label);
	}

	.chapter a,
	.status a {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--touch-target);
		color: var(--neon);
		text-decoration: underline;
		text-underline-offset: 0.18em;
	}

	.chapter a:hover,
	.status a:hover {
		color: var(--accent);
	}

	.meta {
		color: var(--text-meta);
	}

	.portrait-bay {
		position: relative;
		inline-size: 7rem;
		block-size: 7rem;
	}

	img {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
		border: 1px solid var(--border-muted);
	}

	.glitch img {
		animation: glitch 480ms steps(2, end);
	}

	.bio {
		color: var(--text-secondary);
		line-height: var(--line-height-body);
	}

	.tags {
		gap: var(--space-xs) var(--space-md);
	}

	.tags li {
		color: var(--text-secondary);
		font-size: var(--font-size-sm);
	}

	@keyframes glitch {
		50% {
			transform: translateX(1px);
		}
	}

	@media (width < 40rem) {
		.portrait-row {
			grid-template-columns: 9rem minmax(0, 1fr);
			grid-template-areas:
				'photo status'
				'role role';
		}

		.portrait-bay {
			grid-area: photo;
			inline-size: 9rem;
			block-size: 9rem;
		}

		.status {
			grid-area: status;
			min-inline-size: 0;
		}

		.role {
			grid-area: role;
			min-inline-size: 0;
		}

		.role p:last-child {
			color: var(--text-secondary);
			font-size: var(--font-size-sm);
			line-height: var(--line-height-snug);
		}

		.tags {
			order: 1;
		}

		.bio,
		.matrix {
			order: 2;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.glitch img {
			animation: none;
		}
	}
</style>
