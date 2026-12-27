<script lang="ts">
	import type {
		ActivityEntry,
		ReportProfile,
		TimekeepingDiscrepancy
	} from '$lib/payroll/documentation';
	import type { ReportCatalog, ReportScope } from '$lib/payroll/report';
	import { buildShiftShare } from '$lib/payroll/shift-share';

	let {
		catalog,
		profile,
		activity,
		discrepancies,
		weekStart,
		weekEnd,
		period,
		initialScope,
		anchorDate,
		onclose
	}: {
		catalog: ReportCatalog;
		profile: ReportProfile;
		activity: ActivityEntry[];
		discrepancies: TimekeepingDiscrepancy[];
		weekStart: string;
		weekEnd: string;
		period: { start: string; end: string; label: string };
		initialScope: 'shift' | 'week' | 'period';
		anchorDate: string;
		onclose: () => void;
	} = $props();

	let includeNotes = $state(false);
	let statusMessage = $state('');
	let sharing = $state(false);
	const scope = $derived.by((): ReportScope => {
		if (initialScope === 'shift') return { kind: 'shift', date: anchorDate };
		if (initialScope === 'week') return { kind: 'week', start: weekStart, end: weekEnd };
		return { kind: 'period', ...period };
	});
	const preview = $derived(
		buildShiftShare({ catalog, profile, activity, discrepancies, scope, includeNotes })
	);

	function downloadReport() {
		if (!preview) return;
		const url = URL.createObjectURL(new Blob([preview.text], { type: 'text/plain;charset=utf-8' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = preview.filename;
		document.body.appendChild(link);
		link.click();
		link.remove();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
		statusMessage = 'Report downloaded.';
	}

	async function shareReport() {
		if (!preview || sharing) return;
		sharing = true;
		statusMessage = '';
		try {
			if (typeof navigator.share === 'function') {
				try {
					await navigator.share({ text: preview.text });
					return;
				} catch (error) {
					if (error instanceof DOMException && error.name === 'AbortError') return;
				}
			}
			if (navigator.clipboard?.writeText) {
				try {
					await navigator.clipboard.writeText(preview.text);
					statusMessage = 'Report copied. Paste it into a text message.';
					return;
				} catch {
					// A text download is available even when clipboard access is denied.
				}
			}
			downloadReport();
		} finally {
			sharing = false;
		}
	}
</script>

<div class="shift-report-sheet">
	<div class="report-controls">
		<header>
			<h2>Share report</h2>
			<button type="button" onclick={onclose}>Close</button>
		</header>
		{#if preview}
			<label><input type="checkbox" bind:checked={includeNotes} /> Include notes</label>
		{/if}
	</div>
	{#if preview}
		<article class="shift-report" aria-label="Employee shift report preview">
			<pre>{preview.text}</pre>
		</article>
		<div class="report-controls actions">
			<button class="primary" type="button" onclick={shareReport} disabled={sharing}>
				Share
			</button>
			<button type="button" onclick={() => window.print()}>Print / Save as PDF</button>
			<button type="button" onclick={downloadReport}>Download text</button>
			{#if statusMessage}<p role="status">{statusMessage}</p>{/if}
		</div>
	{:else}
		<p class="empty">No recorded tours in this range.</p>
	{/if}
</div>

<style>
	.shift-report-sheet {
		position: fixed;
		inset: 0;
		z-index: 30;
		overflow: auto;
		background: #f5f5f4;
		color: #1c1917;
		padding: 1rem 1rem 2rem;
	}

	.report-controls,
	.shift-report,
	.empty {
		max-width: 36rem;
		margin: 0 auto;
	}

	.report-controls {
		display: grid;
		gap: 0.75rem;
		margin-bottom: 1rem;
	}

	header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.5rem;
	}

	h2 {
		margin: 0;
	}

	label {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	button {
		font: inherit;
		border: 1px solid #44403c;
		background: #ffffff;
		color: #1c1917;
		padding: 0.55rem 0.8rem;
		min-height: 2.75rem;
	}

	.primary {
		background: #1c1917;
		color: #ffffff;
	}

	.shift-report {
		background: #ffffff;
		border: 1px solid #d6d3d1;
		padding: 1rem;
	}

	pre {
		font: inherit;
		line-height: 1.55;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		margin: 0;
	}

	.actions {
		margin-top: 1rem;
	}

	@media print {
		.shift-report-sheet {
			position: static;
			overflow: visible;
			background: #ffffff;
			padding: 0;
		}

		.report-controls {
			display: none !important;
		}

		.shift-report {
			max-width: none;
			border: 0;
			padding: 0;
		}
	}
</style>
