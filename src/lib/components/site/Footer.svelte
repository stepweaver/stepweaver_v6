<script lang="ts">
	import LambdaText from '$lib/components/site/LambdaText.svelte';
	import { identity } from '$lib/data/identity';

	type FooterLink = {
		label: string;
		href: string;
		external?: boolean;
	};

	const year = new Date().getFullYear();

	const links: FooterLink[] = [
		{
			label: 'GitHub',
			href: identity.links.github,
			external: true
		},
		{
			label: 'Dice Roller',
			href: '/dice-roller'
		},
		{
			label: 'Privacy',
			href: '/privacy'
		},
		{
			label: 'Contact',
			href: identity.links.contact
		}
	];
</script>

<footer class="site-footer">
	<div class="site-footer-inner">
		<div class="site-footer-mark">
			<a href="/terminal"><LambdaText text={identity.brand} /></a>
			© {year}
		</div>

		<nav aria-label="Footer navigation">
			<ul class="site-footer-links">
				{#each links as link (link.href)}
					<li>
						<a
							href={link.href}
							target={link.external ? '_blank' : undefined}
							rel={link.external ? 'noopener noreferrer' : undefined}
						>
							{link.label}
						</a>
					</li>
				{/each}
			</ul>
		</nav>
	</div>
</footer>

<style>
	.site-footer {
		position: relative;
		z-index: 16;
		transform: translateY(var(--footer-slide, 0px));
		pointer-events: auto;
		background: var(--canvas);
		padding-inline: max(var(--page-gutter), env(safe-area-inset-left, 0px))
			max(var(--page-gutter), env(safe-area-inset-right, 0px));
		padding-block: var(--space-sm) calc(var(--space-sm) + env(safe-area-inset-bottom, 0px));
		border-block-start: 1px solid var(--border-muted);
	}

	.site-footer-inner {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-md);
		max-inline-size: var(--content-width-wide);
		margin-inline: auto;
	}

	.site-footer-mark {
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		color: var(--text-muted);

		a {
			transition: color var(--duration) var(--ease);

			&:hover {
				color: var(--neon);
			}
		}
	}

	.site-footer-links {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		justify-content: center;
		gap: var(--space-md);
		font-size: var(--font-size-xs);
		color: var(--text-muted);

		a {
			transition: color var(--duration) var(--ease);

			&:hover {
				color: var(--neon);
			}
		}
	}

	@media (width < 40rem) {
		.site-footer {
			padding-block: var(--space-xs) calc(var(--space-xs) + env(safe-area-inset-bottom, 0px));
		}

		.site-footer-inner {
			gap: 0;
		}

		.site-footer-links {
			gap: 0 var(--space-md);

			a {
				display: inline-flex;
				align-items: center;
				min-block-size: 2rem;
			}
		}
	}

	@media (width >= 40rem) {
		.site-footer-inner {
			flex-direction: row;
		}
	}
</style>
