<script lang="ts">
	import MatrixLink from '$lib/components/home/MatrixLink.svelte';
	import { identity, OPERATOR_CHAPTER, OPERATOR_TAGS } from '$lib/data/identity';
</script>

<section class="operator-card" data-snow-surface="operator-card" aria-label="Operator profile">
	<header class="card-top">
		<div class="profile-line">
			<p class="label">Profile</p>
			<p class="label">Profile ID <span class="profile-id">HMFIC-01</span></p>
		</div>
		<h2>{identity.name}</h2>
		<p class="role">{identity.title}</p>
	</header>

	<dl class="profile-details">
		<div class="location">
			<dt class="label">Location</dt>
			<dd>{identity.location}</dd>
		</div>
		<div class="status">
			<dt class="label">Availability</dt>
			<dd><a href="/resume">Open to work</a></dd>
		</div>
		<div class="chapter">
			<dt class="label">Current chapter</dt>
			<dd><a href="/field-journal">{OPERATOR_CHAPTER}</a></dd>
		</div>
	</dl>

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
		display: grid;
		gap: var(--space-md);
		position: relative;
		min-inline-size: 0;
		padding-block: var(--space-md);
		border-block: 1px solid var(--border-muted);
		color: var(--text);
		font-family: var(--font-family-ibm);
	}

	.card-top {
		display: grid;
		gap: var(--space-xs);
		min-inline-size: 0;
	}

	.profile-line {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: baseline;
		gap: var(--space-xs) var(--space-md);
	}

	.profile-id {
		margin-inline-start: var(--space-xs);
		color: var(--text-secondary);
	}

	h2 {
		color: var(--text);
		font-size: var(--font-size-3xl);
		line-height: var(--line-height-tight);
		text-transform: uppercase;
		overflow-wrap: anywhere;
	}

	.role {
		color: var(--neon);
		font-size: var(--font-size-base);
		line-height: var(--line-height-snug);
	}

	.profile-details {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-sm) var(--space-md);
		margin: 0;
	}

	.profile-details > div {
		min-inline-size: 0;
	}

	.chapter {
		grid-column: 1 / -1;
	}

	.profile-details dd {
		margin: 0;
	}

	.location dd,
	.profile-details a {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--touch-target);
		overflow-wrap: anywhere;
	}

	.profile-details a {
		color: var(--neon);
		text-decoration: underline;
		text-underline-offset: 0.18em;
	}

	.profile-details a:hover {
		color: var(--accent);
	}

	.label {
		color: var(--text-label);
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		letter-spacing: var(--letter-spacing-wide);
		text-transform: uppercase;
	}

	.bio {
		color: var(--text-secondary);
		line-height: var(--line-height-body);
	}

	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-xs) var(--space-md);
	}

	.tags li {
		color: var(--text-secondary);
		font-size: var(--font-size-sm);
	}

	.matrix {
		min-inline-size: 0;
	}
</style>
