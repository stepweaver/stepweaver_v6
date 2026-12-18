<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import Environment from '$lib/components/effects/Environment.svelte';
	import SignatureBackground from '$lib/components/effects/SignatureBackground.svelte';
	import CommandPalette from '$lib/components/site/CommandPalette.svelte';
	import LambdaChat from '$lib/components/site/LambdaChat.svelte';
	import Footer from '$lib/components/site/Footer.svelte';
	import Navbar from '$lib/components/site/Navbar.svelte';

	let { children } = $props();
	const consoleRoute = $derived(page.url.pathname === '/terminal');
	const privateDashboard = $derived(
		page.url.pathname === '/payroll' || page.url.pathname.startsWith('/payroll/')
	);

	let main: HTMLElement | undefined;
	let pageFade: Animation | undefined;
	let footerIdle = $state(false);
	let refreshFooter: (() => void) | undefined;

	onMount(() => {
		let idleTimer = 0;
		const showFooter = () => {
			footerIdle = false;
			window.clearTimeout(idleTimer);
			idleTimer = window.setTimeout(() => {
				const root = document.scrollingElement ?? document.documentElement;
				// Short pages and the real end of long pages always retain the footer.
				footerIdle = root.scrollHeight - root.clientHeight - root.scrollTop > 2;
			}, 2000);
		};

		refreshFooter = showFooter;
		window.addEventListener('scroll', showFooter, { passive: true });
		window.addEventListener('resize', showFooter);
		const observer = new ResizeObserver(showFooter);
		if (main) observer.observe(main);
		showFooter();

		return () => {
			window.clearTimeout(idleTimer);
			window.removeEventListener('scroll', showFooter);
			window.removeEventListener('resize', showFooter);
			observer.disconnect();
			refreshFooter = undefined;
		};
	});

	afterNavigate(({ from, to, type }) => {
		refreshFooter?.();
		pageFade?.cancel();

		if (
			!main ||
			!from ||
			!to ||
			type === 'popstate' ||
			from.url.pathname === to.url.pathname ||
			from.route.id === '/(marketing)/terminal' ||
			to.route.id === '/(marketing)/terminal' ||
			window.matchMedia('(prefers-reduced-motion: reduce)').matches
		) {
			return;
		}

		pageFade = main.animate([{ opacity: 0.6 }, { opacity: 1 }], {
			duration: 220,
			easing: 'ease-out'
		});
	});
</script>

<div class="site-shell" class:console-route={consoleRoute}>
	<SignatureBackground />
	{#if !privateDashboard}
		<Environment />
	{/if}
	<a class="skip-link" href="#main">Skip to main content</a>
	<Navbar />

	<main id="main" bind:this={main}>
		{@render children()}
	</main>

	<div class="site-bottom" class:footer-idle={footerIdle && !consoleRoute}>
		{#if !consoleRoute}
			<Footer />
			{#if !privateDashboard}
				<LambdaChat />
			{/if}
		{/if}
		<CommandPalette />
	</div>
</div>

<style>
	.site-shell {
		position: relative;
		z-index: 0;
		isolation: isolate;
		display: flex;
		flex-direction: column;
		min-block-size: 100vh;
		min-block-size: 100dvb;
		background: var(--canvas);
		color: var(--text);
	}

	main {
		flex: 1 0 auto;
		min-inline-size: 0;
	}

	.site-shell:not(.console-route) main {
		/* Leave the last content reachable above the floating corner controls. */
		padding-block-end: calc(var(--touch-target) + 2 * var(--space-md));
	}

	/* Keep the footer in flow so its actual height is always reserved. */
	.site-bottom {
		position: sticky;
		inset-block-end: 0;
		z-index: 45;
		flex: none;
		pointer-events: none;
		--footer-offset: 100%;
		--footer-opacity: 1;
		--footer-pointer-events: auto;
	}

	.site-bottom.footer-idle {
		--footer-offset: env(safe-area-inset-bottom, 0px);
		--footer-opacity: 0;
		--footer-pointer-events: none;
	}

	/* Do not hide links under the pointer or a keyboard user's focus. */
	.site-bottom.footer-idle:has(:global(.site-footer:hover)),
	.site-bottom.footer-idle:has(:global(.site-footer:focus-within)) {
		--footer-offset: 100%;
		--footer-opacity: 1;
		--footer-pointer-events: auto;
	}

	@media (width < 40rem) {
		main {
			--page-top-space: var(--space-md);
		}
	}

	.skip-link {
		position: absolute;
		inset-inline-start: var(--space-md);
		inset-block-start: var(--space-md);
		z-index: 40;
		transform: translateY(-200%);
		background: var(--surface);
		color: var(--text);
		padding: 0.4rem 0.6rem;
	}

	.skip-link:focus {
		transform: none;
	}

	.site-shell.console-route {
		block-size: var(--console-viewport-height, 100dvb);
		min-block-size: 0;
		overflow: hidden;
	}

	.site-shell.console-route main {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		min-block-size: 0;
	}

	.console-route :global(.palette-trigger) {
		display: none;
	}
</style>
