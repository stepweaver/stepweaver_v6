<script lang="ts">
	import SignalLabel from '$lib/components/ui/SignalLabel.svelte';
	import SignalLayers from '$lib/components/ui/SignalLayers.svelte';
	import { page } from '$app/state';
	import EnvironmentToggle from '$lib/components/effects/EnvironmentToggle.svelte';
	import LambdaText from '$lib/components/site/LambdaText.svelte';
	import { requestPaletteToggle } from '$lib/components/site/palette-bus';
	import ThemeControls from '$lib/components/site/ThemeControls.svelte';
	import { identity } from '$lib/data/identity';
	import { PRIMARY_NAV } from '$lib/data/navigation';

	let menuOpen = $state(false);
	let menuButton: HTMLButtonElement | undefined;
	let openedAt = '';
	const path = $derived(page.url.pathname);

	$effect(() => {
		if (menuOpen && path !== openedAt) {
			menuOpen = false;
		}
	});

	function toggleMenu() {
		openedAt = path;
		menuOpen = !menuOpen;
	}

	function onKey(event: KeyboardEvent) {
		if (event.key !== 'Escape' || !menuOpen || document.querySelector('dialog:modal')) return;
		if (event.target instanceof Element && event.target.closest('select')) return;
		menuOpen = false;
		menuButton?.focus();
	}
</script>

<svelte:window onkeydown={onKey} />

<header class="site-header">
	<div class="site-header-inner">
		<a href="/" class="site-logo">// <LambdaText text={identity.brand} /></a>

		<nav class="desktop-nav" aria-label="Primary">
			{#each PRIMARY_NAV as link (link.href)}
				<a href={link.href} class="nav-link" aria-current={path === link.href ? 'page' : undefined}>
					<SignalLabel text={link.label} />
				</a>
			{/each}
		</nav>

		<div class="header-tools">
			<button
				type="button"
				class="palette-link"
				aria-haspopup="dialog"
				onclick={requestPaletteToggle}
			>
				<SignalLabel text="Search" />
				<SignalLayers />
			</button>
			<ThemeControls />
			<div class="header-effects">
				<EnvironmentToggle />
			</div>

			<button
				type="button"
				class="menu-toggle"
				bind:this={menuButton}
				aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
				aria-expanded={menuOpen}
				aria-controls="mobile-navigation"
				onclick={toggleMenu}
			>
				{#if menuOpen}
					<span class="menu-close" aria-hidden="true">×</span>
				{:else}
					<span class="menu-icon" aria-hidden="true">
						<span></span>
						<span></span>
						<span></span>
					</span>
				{/if}
				<SignalLayers />
			</button>
		</div>
	</div>

	{#if menuOpen}
		<nav id="mobile-navigation" class="mobile-nav" aria-label="Mobile">
			<div class="mobile-nav-inner">
				{#each PRIMARY_NAV as link (link.href)}
					<a
						href={link.href}
						class="mobile-link"
						aria-current={path === link.href ? 'page' : undefined}
					>
						<SignalLabel text={link.label} />
					</a>
				{/each}
				<div class="mobile-appearance">
					<ThemeControls variant="menu" />
					<EnvironmentToggle variant="menu" />
				</div>
			</div>
		</nav>
	{/if}
</header>

<style>
	.site-header {
		position: sticky;
		inset-block-start: 0;
		z-index: 40;
		padding-block-start: env(safe-area-inset-top, 0px);
		background: var(--canvas);
		border-block-end: 1px solid var(--border-muted);
	}

	.site-header-inner {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-md);
		max-inline-size: var(--content-width-wide);
		min-block-size: var(--nav-height);
		margin-inline: auto;
		padding-inline: max(var(--page-gutter), env(safe-area-inset-left, 0px))
			max(var(--page-gutter), env(safe-area-inset-right, 0px));
	}

	.header-tools {
		display: flex;
		align-items: center;
		gap: var(--space-md);
		flex-shrink: 0;
	}

	.header-effects {
		display: none;
	}

	.palette-link {
		position: relative;
		display: none;
		align-items: center;
		justify-content: center;
		min-inline-size: var(--touch-target);
		min-block-size: var(--touch-target);
		padding-inline: 0.45rem;
		border: 1px solid color-mix(in oklch, var(--border) 30%, transparent);
		color: var(--text-muted);
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		touch-action: manipulation;
	}

	.site-logo {
		min-inline-size: 0;
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-sm);
		color: var(--neon);
		letter-spacing: var(--letter-spacing-wide);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.desktop-nav {
		display: none;
		align-items: center;
		gap: var(--space-lg);
	}

	.nav-link,
	.mobile-link {
		font-size: var(--font-size-xs);
		color: var(--text-muted);
		letter-spacing: var(--letter-spacing-wide);
		text-transform: uppercase;
		transition: color var(--duration) var(--ease);

		&:hover {
			color: var(--accent);
		}
	}

	.nav-link[aria-current='page'],
	.mobile-link[aria-current='page'] {
		color: var(--neon);
		text-decoration: underline;
		text-underline-offset: 0.25em;
	}

	.menu-toggle {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		inline-size: var(--touch-target);
		block-size: var(--touch-target);
		color: var(--neon);
		border: 1px solid color-mix(in oklch, var(--border) 30%, transparent);
		touch-action: manipulation;
	}

	.menu-close {
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xl);
		line-height: 1;
	}

	.menu-icon {
		display: flex;
		flex-direction: column;
		gap: var(--space-xs);

		span {
			display: block;
			inline-size: 1.25rem;
			block-size: 1px;
			background: var(--neon);
		}
	}

	.mobile-nav {
		background: var(--surface);
		border-block-start: 1px solid var(--border-muted);
		padding-inline: max(var(--page-gutter), env(safe-area-inset-left, 0px))
			max(var(--page-gutter), env(safe-area-inset-right, 0px));
		padding-block: var(--space-md);
	}

	.mobile-nav-inner {
		display: flex;
		flex-direction: column;
		max-inline-size: var(--content-width-wide);
		margin-inline: auto;
	}

	.mobile-link {
		font-size: var(--font-size-sm);
		display: flex;
		align-items: center;
		min-block-size: var(--touch-target);
		padding-block: var(--space-sm);
		border-block-end: 1px solid color-mix(in oklch, var(--border) 10%, transparent);
	}

	.mobile-appearance {
		margin-block-start: var(--space-md);
		padding-block-start: var(--space-md);
		border-block-start: 1px solid var(--border-muted);
	}

	@media (width < 64rem) {
		.site-header-inner {
			flex-wrap: nowrap;
			gap: var(--space-sm);
		}

		.header-tools {
			gap: var(--space-sm);
		}

		.palette-link {
			display: inline-flex;
		}
	}

	@media (width >= 64rem) {
		.desktop-nav {
			display: flex;
		}

		.header-effects {
			display: block;
		}

		.menu-toggle,
		.mobile-nav {
			display: none;
		}
	}
</style>
