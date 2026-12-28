<script lang="ts">
	import SignalLabel from '$lib/components/ui/SignalLabel.svelte';
	import SignalLayers from '$lib/components/ui/SignalLayers.svelte';
	import { onMount, tick } from 'svelte';
	import { registerSharedChatDraft } from '$lib/chat/shared-draft';
	import LambdaText from '$lib/components/site/LambdaText.svelte';

	type Turn = { role: 'user' | 'assistant'; content: string; error?: boolean };

	let open = $state(false);
	let draft = $state('');
	let turns = $state<Turn[]>([]);
	let sending = $state(false);
	let ready = $state(false);
	let launcher: HTMLButtonElement | undefined = $state();
	let field = $state<HTMLInputElement | null>(null);
	let request: AbortController | undefined;
	let alive = true;

	function showDraft(next: string) {
		open = true;
		draft = next;
		void tick().then(() => field?.focus());
	}

	function minimize() {
		open = false;
		void tick().then(() => launcher?.focus());
	}

	onMount(() => {
		ready = true;
		const stop = registerSharedChatDraft(showDraft);
		return () => {
			alive = false;
			request?.abort();
			stop();
		};
	});

	function onKey(event: KeyboardEvent) {
		if (event.key !== 'Escape' || !open) return;
		if (document.querySelector('dialog:modal')) return;
		event.preventDefault();
		minimize();
	}

	async function send() {
		const message = draft.trim();
		if (!message || sending) return;
		draft = '';
		turns = [...turns, { role: 'user', content: message }];
		sending = true;
		request?.abort();
		const controller = new AbortController();
		request = controller;
		const timer = setTimeout(() => controller.abort(), 25_000);
		try {
			const response = await fetch('/api/chat', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				signal: controller.signal,
				body: JSON.stringify({
					channel: 'widget',
					messages: turns
						.filter((turn) => !turn.error)
						.slice(-8)
						.map((turn) => ({ role: turn.role, content: turn.content }))
				})
			});
			if (!alive) return;
			const data = (await response.json()) as { message?: string; error?: string };
			if (!alive) return;
			if (!response.ok || !data.message) {
				turns = [
					...turns,
					{
						role: 'assistant',
						content: data.error || 'λlambda could not reach the model. This chat is still open.',
						error: true
					}
				];
				return;
			}
			turns = [...turns, { role: 'assistant', content: data.message }];
		} catch {
			if (!alive) return;
			turns = [
				...turns,
				{
					role: 'assistant',
					content: 'λlambda could not reach the model. This chat is still open.',
					error: true
				}
			];
		} finally {
			clearTimeout(timer);
			if (alive) sending = false;
		}
	}
</script>

<svelte:window onkeydown={onKey} />

<button
	type="button"
	class="open"
	bind:this={launcher}
	aria-label={open ? 'Minimize chat' : 'Open chat'}
	aria-expanded={open}
	title={open ? 'Minimize chat' : 'Open chat'}
	data-ready={ready ? 'true' : 'false'}
	onclick={() => (open ? minimize() : showDraft(draft))}
>
	<SignalLabel text="Chat" />
	<SignalLayers />
</button>

{#if open}
	<section class="chat" aria-label="λlambda chat">
		<header>
			<p><LambdaText text="λlambda" /></p>
			<button type="button" onclick={minimize}>Minimize</button>
		</header>
		<div class="thread" role="log" aria-label="Chat">
			{#if turns.length === 0}
				<p class="hint">Ask about the public site. λlambda is an assistant, not Stephen.</p>
			{/if}
			{#each turns as turn, index (`${index}-${turn.role}`)}
				<p class:error={turn.error} class:user={turn.role === 'user'}>{turn.content}</p>
			{/each}
		</div>
		<form
			onsubmit={(event) => {
				event.preventDefault();
				void send();
			}}
		>
			<label>
				Message
				<input bind:this={field} bind:value={draft} autocomplete="off" maxlength="2000" />
			</label>
			<button type="submit" disabled={sending || !draft.trim()}
				>{sending ? 'Sending' : 'Send'}</button
			>
		</form>
	</section>
{/if}

<style>
	.open,
	.chat {
		position: absolute;
		inset-inline-end: max(var(--space-sm), env(safe-area-inset-right, 0px));
		inset-block-end: calc(var(--footer-offset, 100%) + var(--space-sm));
		z-index: 25;
		pointer-events: auto;
		border: 1px solid var(--border-muted);
		border-radius: 0;
		background: var(--canvas);
		color: var(--text);
		font-family: var(--font-family-ibm);
	}

	.open,
	button,
	input {
		min-block-size: var(--touch-target);
		border: 1px solid var(--border-muted);
		border-radius: 0;
		background: transparent;
		color: var(--text);
		font-family: var(--font-family-ibm);
		font-size: 1rem;
	}

	.open {
		anchor-name: --lambda-chat-launcher;
		padding-inline: var(--space-sm);
		background: var(--canvas);
		color: var(--neon);
	}

	/* Fallback: position above the launcher and the in-flow footer. */
	.chat {
		inset-block-end: calc(var(--footer-offset, 100%) + var(--space-sm) + 3.25rem);
		display: flex;
		flex-direction: column;
		inline-size: min(24rem, calc(100vw - 2 * var(--space-sm)));
		max-block-size: min(32rem, calc(100dvb - var(--footer-offset, 100%) - 5rem));
	}

	/* Desktop + anchor support: attach the panel to the launcher. */
	@supports (anchor-name: --lambda-chat-launcher) {
		@media (min-width: 40rem) {
			.chat {
				inset: auto;
				position-anchor: --lambda-chat-launcher;
				right: anchor(right);
				bottom: calc(anchor(top) + var(--space-sm));
			}
		}
	}

	@media (prefers-reduced-motion: no-preference) {
		.chat {
			animation: lambda-chat-in var(--duration) var(--ease);
		}
	}

	@keyframes lambda-chat-in {
		from {
			opacity: 0;
			transform: translateY(var(--space-xs));
		}

		to {
			opacity: 1;
			transform: none;
		}
	}

	header,
	form {
		display: flex;
		align-items: end;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.55rem;
	}

	header p {
		color: var(--neon);
	}

	.thread {
		display: grid;
		gap: 0.45rem;
		overflow: auto;
		min-block-size: 8rem;
		padding: 0.55rem;
		border-block: 1px solid var(--border-muted);
	}

	.hint,
	.user {
		color: var(--text-muted);
	}

	.error {
		color: var(--danger);
	}

	label {
		display: grid;
		gap: 0.2rem;
		flex: 1 1 auto;
		min-inline-size: 0;
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	input {
		inline-size: 100%;
		padding: 0.35rem 0.5rem;
	}

	button {
		padding: 0.35rem 0.6rem;
	}
</style>
