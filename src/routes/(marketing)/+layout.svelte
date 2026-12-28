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
	let bottom: HTMLDivElement | undefined;
	let footerSlide = $state(0);
	let resetFooter: (() => void) | undefined;

	onMount(() => {
		let previousScrollTop = 0;
		const syncFooter = (trackScroll: boolean) => {
			const root = document.scrollingElement ?? document.documentElement;
			const maxScroll = Math.max(0, root.scrollHeight - root.clientHeight);
			// Clamp Safari's rubber-band overscroll before measuring direction.
			const scrollTop = Math.max(0, Math.min(root.scrollTop, maxScroll));
			const height = bottom?.getBoundingClientRect().height ?? 0;
			const delta = trackScroll ? scrollTop - previousScrollTop : 0;

			// Move one pixel per pixel of scroll, with no delay or easing. Reveal
			// naturally at both document boundaries, including on short pages.
			footerSlide = Math.max(
				0,
				Math.min(footerSlide + delta, height, scrollTop, maxScroll - scrollTop)
			);
			previousScrollTop = scrollTop;
		};

		const onScroll = () => syncFooter(true);
		const onResize = () => syncFooter(false);
		resetFooter = () => {
			footerSlide = 0;
			onResize();
		};
		window.addEventListener('scroll', onScroll, { passive: true });
		window.addEventListener('resize', onResize);
		const observer = new ResizeObserver(onResize);
		if (main) observer.observe(main);
		if (bottom) observer.observe(bottom);
		onResize();

		return () => {
			window.removeEventListener('scroll', onScroll);
			window.removeEventListener('resize', onResize);
			observer.disconnect();
			resetFooter = undefined;
		};
	});

	afterNavigate(({ from, to, type }) => {
		resetFooter?.();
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

	<main id="main" tabindex="-1" bind:this={main}>
		{@render children()}
	</main>

	<div class="site-bottom" bind:this={bottom} style:--footer-scroll-offset="{footerSlide}px">
		{#if !consoleRoute}
			<div class="footer-clip">
				<Footer />
			</div>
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
		--footer-slide: var(--footer-scroll-offset, 0px);
		/* The corner controls follow the visible portion, not the reserved height. */
		--footer-offset: max(env(safe-area-inset-bottom, 0px), calc(100% - var(--footer-slide)));
	}

	.footer-clip {
		overflow: clip;
	}

	/* Keyboard access always reveals the full footer. */
	.site-bottom:has(:global(.site-footer:focus-within)) {
		--footer-slide: 0px;
	}

	@media (prefers-reduced-motion: reduce) {
		.site-bottom {
			--footer-slide: 0px;
		}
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
