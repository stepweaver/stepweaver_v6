<script lang="ts">
	import SignalLabel from '$lib/components/ui/SignalLabel.svelte';
	import SignalLayers from '$lib/components/ui/SignalLayers.svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { tick } from 'svelte';
	import { onMount } from 'svelte';
	import { openSharedChatDraft, sharedChatReady, watchSharedChat } from '$lib/chat/shared-draft';
	import { onPaletteToggle } from '$lib/components/site/palette-bus';
	import LambdaText from '$lib/components/site/LambdaText.svelte';
	import {
		paletteFrame,
		paletteGroups,
		type PaletteEntry,
		type PaletteProject
	} from '$lib/search/palette';
	import {
		loadPaletteWriting,
		requestPaletteWriting,
		type PaletteWritingRequest
	} from '$lib/search/palette-writing';
	import { DESTINATION_ALIASES, SHELL_DESTINATIONS } from '$lib/terminal/routes';
	import { applyTheme, currentTheme, toggleLightDark } from '$lib/theme/apply-theme';
	import { THEME_IDS } from '$lib/theme/themes';

	let open = $state(false);
	let query = $state('');
	let selected = $state(0);
	let chat = $state(false);
	let frame = $state({ top: 8, maxHeight: 480 });
	let inputEl = $state<HTMLInputElement | null>(null);
	let dialog: HTMLDialogElement | undefined = $state();
	let openedAt = '';
	let writingSearch = $state<PaletteWritingRequest>({ phase: 'empty' });
	let writingToken = 0;

	const path = $derived(page.url.pathname);
	const projects = $derived.by(() => {
		const data = page.data as { commandPalette?: { projects?: PaletteProject[] } };
		return data.commandPalette?.projects ?? [];
	});
	const writing = $derived(writingSearch.phase === 'ready' ? writingSearch.posts : []);
	const groups = $derived(
		paletteGroups({
			destinations: SHELL_DESTINATIONS,
			aliases: DESTINATION_ALIASES,
			writing,
			projects,
			themes: THEME_IDS,
			chat,
			query
		})
	);
	const flat = $derived(groups.flatMap((group) => group.items));
	const localCount = $derived(flat.filter((item) => item.action.kind !== 'ask').length);
	const rows = $derived.by(() => {
		const out: Array<
			| { kind: 'header'; key: string; label: string }
			| { kind: 'item'; key: string; item: PaletteEntry; index: number }
		> = [];
		let index = 0;
		for (const group of groups) {
			out.push({ kind: 'header', key: `header-${group.label}`, label: group.label });
			for (const item of group.items) {
				out.push({ kind: 'item', key: item.id, item, index });
				index += 1;
			}
		}
		return out;
	});

	$effect(() => {
		if (open && path !== openedAt) closePalette();
	});

	$effect(() => {
		const last = Math.max(0, flat.length - 1);
		if (selected > last) selected = last;
	});

	$effect(() => {
		if (!open) return;
		const index = selected;
		document.getElementById(`palette-option-${index}`)?.scrollIntoView({ block: 'nearest' });
	});

	$effect(() => {
		if (!open || typeof window === 'undefined') return;
		const visual = window.visualViewport;
		const sync = () => {
			frame = paletteFrame({
				height: visual?.height ?? window.innerHeight,
				offsetTop: visual?.offsetTop ?? 0,
				layoutHeight: window.innerHeight
			});
		};
		sync();
		visual?.addEventListener('resize', sync);
		visual?.addEventListener('scroll', sync);
		window.addEventListener('resize', sync);
		return () => {
			visual?.removeEventListener('resize', sync);
			visual?.removeEventListener('scroll', sync);
			window.removeEventListener('resize', sync);
		};
	});

	function ensureWriting() {
		const phase = writingSearch.phase;
		if (phase === 'ready' || phase === 'pending') return;
		const next = requestPaletteWriting({ phase }, loadPaletteWriting);
		if (next.phase !== 'pending') return;
		const token = ++writingToken;
		writingSearch = next;
		void next.request.then((result) => {
			if (token !== writingToken) return;
			const currentId = flat[selected]?.id;
			writingSearch = result;
			if (!currentId) return;
			const index = flat.findIndex((item) => item.id === currentId);
			if (index >= 0) selected = index;
		});
	}

	function openPalette() {
		openedAt = path;
		query = '';
		selected = 0;
		open = true;
		ensureWriting();
		void tick().then(() => {
			if (!open || !dialog || dialog.open) return;
			dialog.showModal();
			inputEl?.focus({ preventScroll: true });
		});
	}

	function resetPalette() {
		open = false;
		query = '';
		selected = 0;
	}

	function closePalette() {
		dialog?.close();
		resetPalette();
	}

	// Safari versions without closedby support need a backdrop light-dismiss fallback.
	// Only treat a pointer gesture that begins and ends outside the dialog as dismissal.
	$effect(() => {
		if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
		const element = dialog;

		function outside(event: MouseEvent) {
			if (event.target !== element) return false;
			const rect = element.getBoundingClientRect();
			return (
				event.clientX < rect.left ||
				event.clientX > rect.right ||
				event.clientY < rect.top ||
				event.clientY > rect.bottom
			);
		}

		let backdropPress = false;
		const onPointerDown = (event: PointerEvent) => {
			backdropPress = outside(event);
		};
		const onClick = (event: MouseEvent) => {
			if (backdropPress && outside(event)) closePalette();
			backdropPress = false;
		};
		element.addEventListener('pointerdown', onPointerDown);
		element.addEventListener('click', onClick);
		return () => {
			element.removeEventListener('pointerdown', onPointerDown);
			element.removeEventListener('click', onClick);
		};
	});

	function togglePalette() {
		if (open) closePalette();
		else openPalette();
	}

	function move(delta: number) {
		if (flat.length === 0) return;
		selected = Math.min(flat.length - 1, Math.max(0, selected + delta));
	}

	function isEnter(event: KeyboardEvent) {
		return event.key === 'Enter' || event.key === 'NumpadEnter' || event.code === 'Enter';
	}

	function run(entry: PaletteEntry | undefined) {
		if (!entry) return;
		if (entry.action.kind === 'ask') {
			const draft = entry.action.draft;
			closePalette();
			openSharedChatDraft(draft);
			return;
		}
		if (entry.action.kind === 'theme') {
			applyTheme(entry.action.theme);
			closePalette();
			return;
		}
		if (entry.action.kind === 'theme-toggle') {
			applyTheme(toggleLightDark(currentTheme()));
			closePalette();
			return;
		}
		const { href, external } = entry.action;
		closePalette();
		if (external) {
			window.open(href, '_blank', 'noopener,noreferrer');
			return;
		}
		void goto(href);
	}

	function onInputKey(event: KeyboardEvent) {
		if (event.isComposing || event.keyCode === 229) return;
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			move(1);
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			move(-1);
		} else if (isEnter(event)) {
			event.preventDefault();
			run(flat[selected]);
		}
	}

	function onQueryInput() {
		selected = 0;
	}

	onMount(() => {
		chat = sharedChatReady();
		const stopWatch = watchSharedChat(() => {
			chat = sharedChatReady();
		});
		const stopToggle = onPaletteToggle(togglePalette);
		const onKey = (event: KeyboardEvent) => {
			if (
				!event.isComposing &&
				(event.ctrlKey || event.metaKey) &&
				event.key.toLowerCase() === 'k'
			) {
				event.preventDefault();
				event.stopPropagation();
				togglePalette();
				return;
			}
		};
		window.addEventListener('keydown', onKey, true);
		return () => {
			stopWatch();
			stopToggle();
			window.removeEventListener('keydown', onKey, true);
		};
	});
</script>

<button
	type="button"
	class="palette-trigger"
	aria-haspopup="dialog"
	aria-expanded={open}
	onclick={togglePalette}
>
	<SignalLabel text="Ctrl+K" />
	<SignalLayers />
</button>

{#if open}
	<dialog
		class="palette"
		bind:this={dialog}
		aria-label="Command palette"
		closedby="any"
		oncancel={(event) => {
			// Let native Escape/back gestures request dismissal, but synchronize
			// state in the same turn so an immediate Ctrl+K can reopen it.
			event.preventDefault();
			closePalette();
		}}
		onclose={(event) => {
			if (event.currentTarget === dialog && !dialog.open) resetPalette();
		}}
		style:top="{frame.top}px"
		style:max-height="{frame.maxHeight}px"
	>
		<div class="field">
			<input
				bind:this={inputEl}
				bind:value={query}
				role="combobox"
				aria-expanded="true"
				aria-controls="palette-results"
				aria-autocomplete="list"
				aria-label="Search"
				aria-activedescendant={flat.length > 0 ? `palette-option-${selected}` : undefined}
				placeholder="Pages, writing, and themes"
				autocomplete="off"
				autocorrect="off"
				spellcheck="false"
				enterkeyhint="go"
				inputmode="search"
				oninput={onQueryInput}
				onkeydown={onInputKey}
			/>
			<button type="button" class="hint" aria-label="Close command palette" onclick={closePalette}
				>Esc ×</button
			>
		</div>
		<div class="results">
			{#if localCount === 0}
				<p class="empty">No results</p>
			{/if}
			<div
				id="palette-results"
				role="listbox"
				aria-label="Commands"
				aria-busy={writingSearch.phase === 'pending'}
			>
				{#each rows as row (row.key)}
					{#if row.kind === 'header'}
						<div class="group-label" role="presentation">{row.label}</div>
					{:else}
						<button
							type="button"
							id="palette-option-{row.index}"
							class="option"
							role="option"
							aria-selected={row.index === selected}
							data-palette-index={row.index}
							tabindex={-1}
							onpointerdown={(event) => {
								if (event.pointerType === 'mouse') event.preventDefault();
							}}
							onmouseenter={() => (selected = row.index)}
							onclick={() => run(row.item)}
						>
							<span class="option-label"><LambdaText text={row.item.label} /></span>
							{#if row.item.meta}
								<span class="option-meta">{row.item.meta}</span>
							{/if}
						</button>
					{/if}
				{/each}
			</div>
		</div>
		<div class="footer">
			<span>arrows select</span>
			<span>enter open</span>
			<span>esc close</span>
		</div>
	</dialog>
{/if}

<style>
	.palette-trigger {
		position: absolute;
		inset-block-end: calc(var(--footer-offset, 100%) + var(--space-md));
		inset-inline-start: max(var(--space-md), env(safe-area-inset-left, 0px));
		z-index: 30;
		pointer-events: auto;
		min-block-size: var(--touch-target);
		border: 1px solid var(--border-muted);
		background: var(--surface);
		color: var(--text-muted);
		padding: 0.4rem 0.6rem;
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		touch-action: manipulation;
	}

	@media (width < 64rem) {
		.palette-trigger {
			display: none;
		}
	}

	.palette::backdrop {
		pointer-events: auto;
		background: rgb(0 0 0 / 0.62);
		overflow: hidden;
		overscroll-behavior: contain;
	}

	.palette[open] {
		position: fixed;
		inset: auto;
		inset-inline-start: 50%;
		margin: 0;
		padding: 0;
		pointer-events: auto;
		display: flex;
		flex-direction: column;
		inline-size: min(40rem, calc(100vw - 1rem));
		max-inline-size: calc(100vw - 1rem);
		overflow: hidden;
		overscroll-behavior: contain;
		transform: translateX(-50%);
		border: 1px solid color-mix(in oklch, var(--neon) 45%, transparent);
		background: var(--canvas);
		color: var(--text);
	}

	.hint {
		min-block-size: var(--touch-target);
		padding-inline: var(--space-xs);
	}

	.field {
		display: flex;
		align-items: center;
		gap: var(--space-sm);
		flex-shrink: 0;
		padding: var(--space-sm) var(--space-md);
		border-block-end: 1px solid var(--border-muted);
	}

	.field:focus-within {
		box-shadow: inset 0 -2px 0 var(--neon);
	}

	input {
		flex: 1;
		min-inline-size: 0;
		border: 0;
		outline: none;
		background: transparent;
		font-family: var(--font-family-ibm);
		font-size: var(--font-size-sm);
	}

	.hint,
	.group-label,
	.option-meta,
	.footer,
	.empty {
		font-family: var(--font-family-ocr);
		letter-spacing: var(--letter-spacing-wide);
		text-transform: uppercase;
	}

	.hint,
	.footer,
	.empty {
		color: var(--text-muted);
		font-size: var(--font-size-xs);
	}

	.results {
		flex: 1 1 auto;
		min-block-size: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.empty {
		padding: var(--space-md);
	}

	.group-label {
		position: sticky;
		inset-block-start: 0;
		z-index: 1;
		padding: 0.35rem var(--space-md);
		border-block-end: 1px solid color-mix(in oklch, var(--border) 25%, transparent);
		background: var(--canvas);
		color: color-mix(in oklch, var(--neon) 70%, transparent);
		font-size: 0.65rem;
		letter-spacing: var(--letter-spacing-label);
	}

	.option {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-sm);
		inline-size: 100%;
		padding: 0.55rem var(--space-md);
		border-inline-start: 4px solid transparent;
		text-align: start;
		font-family: var(--font-family-ibm);
		font-size: var(--font-size-sm);
	}

	.option[aria-selected='true'] {
		border-inline-start-color: var(--neon);
		background: color-mix(in oklch, var(--neon) 22%, transparent);
		color: var(--neon);
	}

	.option-label {
		min-inline-size: 0;
	}

	.option-meta {
		flex-shrink: 0;
		max-inline-size: 40%;
		overflow: hidden;
		color: var(--text-meta);
		font-size: 0.65rem;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.option[aria-selected='true'] .option-meta {
		color: var(--neon);
	}

	.footer {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-sm) var(--space-md);
		flex-shrink: 0;
		padding: 0.4rem var(--space-md);
		border-block-start: 1px solid var(--border-muted);
	}
</style>
