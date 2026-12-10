<script lang="ts">
	import type {
		ActivityEntry,
		ReportProfile,
		TimekeepingDiscrepancy
	} from '$lib/payroll/documentation';
	import {
		buildShiftReport,
		defaultReportOptions,
		formatReportText,
		reportDownloadName,
		REPORT_PRINT,
		serializeShiftReport,
		shareMethod,
		type ReportCatalog,
		type ReportOptions,
		type ReportScope,
		type ShiftReport
	} from '$lib/payroll/report';

	let {
		catalog,
		profile,
		activity,
		discrepancies,
		csrf,
		canWrite,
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
		csrf: string;
		canWrite: boolean;
		weekStart: string;
		weekEnd: string;
		period: { start: string; end: string; label: string };
		initialScope: 'shift' | 'week' | 'period';
		anchorDate: string;
		onclose: () => void;
	} = $props();

	let options = $state<ReportOptions>(defaultReportOptions());
	// The sheet is mounted for one share request, so these start from that request.
	// svelte-ignore state_referenced_locally
	let scopeKind = $state<'shift' | 'week' | 'period' | 'custom'>(initialScope);
	// svelte-ignore state_referenced_locally
	let customStart = $state(initialScope === 'shift' ? anchorDate : weekStart);
	// svelte-ignore state_referenced_locally
	let customEnd = $state(initialScope === 'shift' ? anchorDate : weekEnd);
	// svelte-ignore state_referenced_locally
	let displayName = $state(profile.displayName);
	// svelte-ignore state_referenced_locally
	let position = $state(profile.position);
	// svelte-ignore state_referenced_locally
	let station = $state(profile.station);
	// svelte-ignore state_referenced_locally
	let activityOn = $state<Record<string, boolean>>(
		Object.fromEntries(activity.map((entry) => [entry.id, entry.includeInReport]))
	);
	// svelte-ignore state_referenced_locally
	let discrepancyOn = $state<Record<string, boolean>>(
		Object.fromEntries(discrepancies.map((entry) => [entry.id, entry.includeInReport]))
	);
	let statusMessage = $state('');

	const scope = $derived.by((): ReportScope => {
		if (scopeKind === 'shift') return { kind: 'shift', date: anchorDate };
		if (scopeKind === 'week') return { kind: 'week', start: weekStart, end: weekEnd };
		if (scopeKind === 'period') {
			return { kind: 'period', start: period.start, end: period.end, label: period.label };
		}
		return { kind: 'custom', start: customStart, end: customEnd };
	});

	const activityIncluded = $derived(new Map(Object.entries(activityOn)));
	const discrepancyIncluded = $derived(new Map(Object.entries(discrepancyOn)));

	const preview = $derived.by((): ShiftReport | null =>
		buildShiftReport({
			catalog,
			profile: { displayName, position, station },
			activity,
			discrepancies,
			options,
			scope,
			generatedAt: new Date().toISOString(),
			activityIncluded,
			discrepancyIncluded
		})
	);

	const rangeEntries = $derived(activity.filter((entry) => inRange(entry.shiftDate)).sort(byTime));
	const rangeGaps = $derived(discrepancies.filter((entry) => inRange(entry.shiftDate)));

	function inRange(date: string): boolean {
		if (scope.kind === 'shift') return date === scope.date;
		return date >= scope.start && date <= scope.end;
	}

	function byTime(left: ActivityEntry, right: ActivityEntry): number {
		return (left.eventAt ?? left.createdAt).localeCompare(right.eventAt ?? right.createdAt);
	}

	function download(text: string, name: string) {
		const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = name;
		link.click();
		URL.revokeObjectURL(url);
	}

	function snapshot(): { report: ShiftReport; text: string } | null {
		const report = preview;
		if (!report) return null;
		const frozen = buildShiftReport({
			catalog,
			profile: { displayName, position, station },
			activity,
			discrepancies,
			options,
			scope,
			generatedAt: report.generatedAt,
			activityIncluded,
			discrepancyIncluded
		});
		if (!frozen) return null;
		serializeShiftReport(frozen);
		return { report: frozen, text: formatReportText(frozen) };
	}

	async function copyReport() {
		const packed = snapshot();
		if (!packed) {
			statusMessage = 'Choose a valid date range first.';
			return;
		}
		const method = shareMethod({
			webShare: false,
			clipboard: Boolean(navigator.clipboard?.writeText)
		});
		if (method === 'clipboard') {
			try {
				await navigator.clipboard.writeText(packed.text);
				statusMessage = 'Copied the report.';
				return;
			} catch {
				download(packed.text, reportDownloadName(packed.report));
				statusMessage = 'Clipboard was unavailable. The report was downloaded instead.';
				return;
			}
		}
		download(packed.text, reportDownloadName(packed.report));
		statusMessage = 'The report was downloaded.';
	}

	async function shareReport() {
		const packed = snapshot();
		if (!packed) {
			statusMessage = 'Choose a valid date range first.';
			return;
		}
		const method = shareMethod({
			webShare: typeof navigator.share === 'function',
			clipboard: Boolean(navigator.clipboard?.writeText)
		});
		if (method === 'web-share') {
			try {
				await navigator.share({ title: 'Employee Shift Report', text: packed.text });
				statusMessage = 'The report was handed to the device share sheet.';
				return;
			} catch (error) {
				if (error instanceof DOMException && error.name === 'AbortError') return;
			}
		}
		if (method === 'clipboard' || navigator.clipboard?.writeText) {
			try {
				await navigator.clipboard.writeText(packed.text);
				statusMessage = 'Sharing is unavailable here. The report was copied instead.';
				return;
			} catch {
				/* download below */
			}
		}
		download(packed.text, reportDownloadName(packed.report));
		statusMessage = 'Sharing is unavailable here. The report was downloaded instead.';
	}

	function printReport() {
		if (!snapshot()) {
			statusMessage = 'Choose a valid date range first.';
			return;
		}
		window.print();
	}

	function chooseCustom() {
		scopeKind = 'custom';
	}
</script>

<div
	class="shift-report-sheet"
	style={`--report-bg:${REPORT_PRINT.background};--report-ink:${REPORT_PRINT.color}`}
>
	<div class="report-controls">
		<div class="report-toolbar">
			<h2>Share report</h2>
			<button type="button" onclick={onclose}>Close</button>
		</div>
		<p class="report-help">
			This preview is the record that will be printed, copied, or shared. Hourly rates, earnings,
			taxes, and deductions are not part of this report.
		</p>
		<fieldset>
			<legend>What to include</legend>
			<label
				><input type="checkbox" bind:checked={options.includeIdentity} /> Employee identity</label
			>
			<label><input type="checkbox" bind:checked={options.includeStation} /> Station</label>
			<label><input type="checkbox" bind:checked={options.includeRoutes} /> Route assignments</label
			>
			<label><input type="checkbox" bind:checked={options.includeClockRings} /> Clock rings</label>
			<label><input type="checkbox" bind:checked={options.includeHours} /> Hours breakdown</label>
			<label
				><input type="checkbox" bind:checked={options.includeWeeklyCumulative} /> Weekly cumulative hours</label
			>
			<label
				><input type="checkbox" bind:checked={options.includeGeneralNotes} /> General notes</label
			>
			<label><input type="checkbox" bind:checked={options.includeActivity} /> Activity log</label>
			<label
				><input type="checkbox" bind:checked={options.includeDiscrepancies} /> Timekeeping discrepancies</label
			>
			<label
				><input type="checkbox" bind:checked={options.includeSupervisorNames} /> Supervisor names</label
			>
		</fieldset>
		<fieldset>
			<legend>Range</legend>
			<div class="scope-row">
				<button
					type="button"
					aria-pressed={scopeKind === 'shift'}
					onclick={() => (scopeKind = 'shift')}
					disabled={!anchorDate}
				>
					This shift
				</button>
				<button
					type="button"
					aria-pressed={scopeKind === 'week'}
					onclick={() => (scopeKind = 'week')}
				>
					This week
				</button>
				<button
					type="button"
					aria-pressed={scopeKind === 'period'}
					onclick={() => (scopeKind = 'period')}
				>
					This pay period
				</button>
			</div>
			<div class="date-row">
				<label>
					From
					<input type="date" bind:value={customStart} oninput={chooseCustom} />
				</label>
				<label>
					Through
					<input type="date" bind:value={customEnd} oninput={chooseCustom} />
				</label>
			</div>
		</fieldset>
		{#if canWrite}
			<form method="POST" action="?/saveReportProfile" class="identity-form">
				<input type="hidden" name="csrf" value={csrf} />
				<input type="hidden" name="week" value={weekStart} />
				<input type="hidden" name="shiftDate" value={anchorDate} />
				<label>
					Name on the report
					<input name="displayName" type="text" maxlength="80" bind:value={displayName} />
				</label>
				<label>
					Position
					<input name="position" type="text" maxlength="80" bind:value={position} />
				</label>
				<label>
					Station or installation
					<input name="station" type="text" maxlength="80" bind:value={station} />
				</label>
				<button type="submit">Save identity for next time</button>
			</form>
		{:else}
			<div class="identity-form">
				<label>
					Name on the report
					<input type="text" maxlength="80" bind:value={displayName} />
				</label>
				<label>
					Position
					<input type="text" maxlength="80" bind:value={position} />
				</label>
				<label>
					Station or installation
					<input type="text" maxlength="80" bind:value={station} />
				</label>
			</div>
		{/if}
		{#if options.includeActivity && rangeEntries.length > 0}
			<fieldset>
				<legend>Activity entries</legend>
				{#each rangeEntries as entry (entry.id)}
					<label>
						<input type="checkbox" bind:checked={activityOn[entry.id]} />
						{entry.shiftDate}: {entry.body}
					</label>
				{/each}
			</fieldset>
		{/if}
		{#if options.includeDiscrepancies && rangeGaps.length > 0}
			<fieldset>
				<legend>Discrepancies</legend>
				{#each rangeGaps as entry (entry.id)}
					<label>
						<input type="checkbox" bind:checked={discrepancyOn[entry.id]} />
						{entry.shiftDate}: {entry.description || 'Discrepancy'}
					</label>
				{/each}
			</fieldset>
		{/if}
		<div class="export-row">
			<button type="button" onclick={printReport}>Print / Save as PDF</button>
			<button type="button" onclick={copyReport}>Copy report</button>
			<button type="button" onclick={shareReport}>Share</button>
		</div>
		{#if statusMessage}
			<p role="status">{statusMessage}</p>
		{/if}
	</div>

	{#if preview}
		<article class="shift-report" aria-label="Employee shift report preview">
			<header>
				<h2>Employee Shift Report</h2>
				<p>{preview.period.label}</p>
				<p>{preview.period.start} through {preview.period.end}</p>
				<p>Generated {preview.generatedAt}</p>
			</header>
			<section>
				<h3>Employee</h3>
				<dl>
					<div>
						<dt>Name</dt>
						<dd>{preview.employee.displayName ?? 'Not recorded'}</dd>
					</div>
					<div>
						<dt>Position</dt>
						<dd>{preview.employee.position ?? 'Not recorded'}</dd>
					</div>
					<div>
						<dt>Station or installation</dt>
						<dd>{preview.employee.station ?? 'Not recorded'}</dd>
					</div>
				</dl>
			</section>
			<section class="hours-summary">
				<h3>{preview.days.length > 1 ? 'Period summary' : 'Hours summary'}</h3>
				<dl>
					<div>
						<dt>Net working hours</dt>
						<dd>
							{preview.summary.net
								? `${preview.summary.net.decimal} (${preview.summary.net.hoursMinutes})`
								: 'Incomplete'}
						</dd>
					</div>
					<div>
						<dt>Unpaid break</dt>
						<dd>
							{preview.summary.unpaidBreak
								? `${preview.summary.unpaidBreak.decimal} (${preview.summary.unpaidBreak.hoursMinutes})`
								: 'Not recorded'}
						</dd>
					</div>
					<div>
						<dt>Regular</dt>
						<dd>
							{preview.summary.regular
								? `${preview.summary.regular.decimal} (${preview.summary.regular.hoursMinutes})`
								: 'Not classified'}
						</dd>
					</div>
					<div>
						<dt>Overtime</dt>
						<dd>
							{preview.summary.overtime
								? `${preview.summary.overtime.decimal} (${preview.summary.overtime.hoursMinutes})`
								: 'Not classified'}
						</dd>
					</div>
					<div>
						<dt>Penalty overtime</dt>
						<dd>
							{preview.summary.penalty
								? `${preview.summary.penalty.decimal} (${preview.summary.penalty.hoursMinutes})`
								: 'Not classified'}
						</dd>
					</div>
					{#if preview.summary.extended}
						<div>
							<dt>Past 12 or 60</dt>
							<dd>{preview.summary.extended.decimal} ({preview.summary.extended.hoursMinutes})</dd>
						</div>
					{/if}
				</dl>
				{#if preview.summary.bar}
					<div class="hours-visual" role="img" aria-label={preview.summary.bar.text}>
						<div class="hours-track">
							{#each preview.summary.bar.segments as segment (segment.kind)}
								<span class={`bar bar-${segment.kind}`} style={`width:${segment.widthPercent}%`}
								></span>
							{/each}
						</div>
						<p>{preview.summary.bar.text}</p>
					</div>
				{/if}
			</section>
			{#each preview.days as day (day.date)}
				<section class="shift-day">
					<h3>{day.date}</h3>
					<p class="source-line">
						{day.hoursSource === 'clock-rings'
							? 'Personally recorded clock rings'
							: day.hoursSource === 'paid-leave'
								? 'Paid leave on file, not a clock-ring tour'
								: day.hoursSource === 'non-working'
									? 'Non-working day'
									: 'Record incomplete. Missing rings were not filled in.'}
					</p>
					{#if day.route}<p>Route or assignment: {day.route}</p>{/if}
					{#if day.weeklyCumulative}
						<p>
							Weekly cumulative: {day.weeklyCumulative.decimal} ({day.weeklyCumulative
								.hoursMinutes})
						</p>
					{/if}
					{#if day.shifts.length > 0}
						<table class="ring-table">
							<caption>Clock rings for {day.date}.</caption>
							<thead>
								<tr>
									<th scope="col">Begin tour</th>
									<th scope="col">Out to lunch</th>
									<th scope="col">In from lunch</th>
									<th scope="col">End tour</th>
									<th scope="col">Elapsed</th>
									<th scope="col">Unpaid break</th>
									<th scope="col">Net</th>
								</tr>
							</thead>
							<tbody>
								{#each day.shifts as shift, index (`${day.date}-${index}`)}
									<tr>
										<td data-label="Begin tour">{shift.beginTour ?? 'Not recorded'}</td>
										<td data-label="Out to lunch">{shift.outToLunch ?? 'Not recorded'}</td>
										<td data-label="In from lunch">{shift.inFromLunch ?? 'Not recorded'}</td>
										<td data-label="End tour">{shift.endTour ?? 'Not recorded'}</td>
										<td data-label="Elapsed"
											>{shift.elapsed
												? `${shift.elapsed.decimal} (${shift.elapsed.hoursMinutes})`
												: 'Not recorded'}</td
										>
										<td data-label="Unpaid break"
											>{shift.unpaidBreak
												? `${shift.unpaidBreak.decimal} (${shift.unpaidBreak.hoursMinutes})`
												: 'Not recorded'}</td
										>
										<td data-label="Net"
											>{shift.net
												? `${shift.net.decimal} (${shift.net.hoursMinutes})`
												: 'Incomplete'}</td
										>
									</tr>
									{#each shift.additionalRings as ring (`${ring.label}-${ring.ring}`)}
										<tr>
											<td colspan="7" data-label={ring.label}>{ring.label}: {ring.ring}</td>
										</tr>
									{/each}
									{#if shift.reasons.length > 0}
										<tr>
											<td colspan="7">{shift.reasons.join('. ')}</td>
										</tr>
									{/if}
								{/each}
							</tbody>
						</table>
					{:else}
						<p>No clock rings recorded.</p>
					{/if}
					{#if day.classificationPairs}
						<p>
							Regular {day.classificationPairs.regular.decimal} ({day.classificationPairs.regular
								.hoursMinutes}) · Overtime {day.classificationPairs.overtime.decimal} ({day
								.classificationPairs.overtime.hoursMinutes}) · Penalty overtime {day
								.classificationPairs.penalty.decimal} ({day.classificationPairs.penalty
								.hoursMinutes})
							{#if day.classificationPairs.extended}
								· Past 12 or 60 {day.classificationPairs.extended.decimal} ({day.classificationPairs
									.extended.hoursMinutes})
							{/if}
						</p>
						{#if day.bar}
							<p class="bar-text">{day.bar.text}</p>
							<div class="hours-track" aria-hidden="true">
								{#each day.bar.segments as segment (segment.kind)}
									<span class={`bar bar-${segment.kind}`} style={`width:${segment.widthPercent}%`}
									></span>
								{/each}
							</div>
						{/if}
					{/if}
					{#if day.notes.length > 0}
						<h4>Notes</h4>
						{#each day.notes as note, index (`note-${index}`)}
							<p>{note}</p>
						{/each}
					{/if}
					{#if day.activity.length > 0}
						<h4>Activity log</h4>
						<ol>
							{#each day.activity as entry, index (`act-${index}`)}
								<li>
									<p>
										{entry.category ?? 'Note'} · event {entry.eventAt ?? 'time not recorded'} · written
										{entry.createdAt}
									</p>
									{#if entry.supervisorName}<p>Supervisor: {entry.supervisorName}</p>{/if}
									<p>{entry.body}</p>
								</li>
							{/each}
						</ol>
					{/if}
					{#each day.discrepancies as gap, index (`gap-${index}`)}
						<h4>Timekeeping discrepancy</h4>
						<p>{gap.status} · observed {gap.observedOn}</p>
						<p>
							Personally recorded: {gap.personal
								? `${gap.personal.decimal} (${gap.personal.hoursMinutes})`
								: 'Not entered'}
						</p>
						<p>
							Officially reported: {gap.official
								? `${gap.official.decimal} (${gap.official.hoursMinutes})`
								: 'Not entered'}
						</p>
						<p>
							Difference: {gap.difference
								? `${gap.difference.decimal} (${gap.difference.hoursMinutes})`
								: 'Not calculated'}
						</p>
						<p>{gap.differenceNote}</p>
						{#if gap.description}<p>{gap.description}</p>{/if}
						{#if gap.requestedCorrection}<p>Requested correction: {gap.requestedCorrection}</p>{/if}
						{#if gap.supervisorName}<p>Supervisor: {gap.supervisorName}</p>{/if}
					{/each}
				</section>
			{/each}
			{#if preview.limitations.length > 0}
				<section>
					<h3>Notes on these hours</h3>
					<ul>
						{#each preview.limitations as note, index (`limit-${index}`)}
							<li>{note}</li>
						{/each}
					</ul>
				</section>
			{/if}
			<p class="disclaimer">{preview.disclaimer}</p>
		</article>
	{:else}
		<p class="report-help" role="status">
			That date range is not valid. Use a start on or before the end, within 120 days.
		</p>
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
	.shift-report {
		max-width: 46rem;
		margin: 0 auto;
	}

	.report-controls {
		display: grid;
		gap: 0.75rem;
		margin-bottom: 1.5rem;
	}

	.report-toolbar,
	.scope-row,
	.export-row,
	.date-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: end;
	}

	.report-toolbar {
		justify-content: space-between;
		align-items: center;
	}

	.report-toolbar h2,
	.shift-report h2,
	.shift-report h3,
	.shift-report h4 {
		margin: 0;
	}

	.report-help,
	.disclaimer {
		margin: 0;
		font-size: 0.9rem;
	}

	fieldset {
		border: 1px solid #d6d3d1;
		display: grid;
		gap: 0.35rem;
		margin: 0;
		padding: 0.75rem;
	}

	label {
		display: flex;
		gap: 0.4rem;
		align-items: flex-start;
	}

	.identity-form,
	.date-row label {
		display: grid;
		gap: 0.25rem;
	}

	.identity-form {
		gap: 0.5rem;
	}

	input,
	button {
		font: inherit;
	}

	button {
		border: 1px solid #44403c;
		background: #fff;
		color: #1c1917;
		padding: 0.55rem 0.8rem;
		min-height: 2.75rem;
	}

	button[aria-pressed='true'] {
		background: #1c1917;
		color: #fff;
	}

	.shift-report {
		background: #ffffff;
		color: #1c1917;
		padding: 1.25rem;
		border: 1px solid #d6d3d1;
	}

	.shift-report header,
	.shift-report section {
		margin-top: 1rem;
	}

	.shift-report header {
		margin-top: 0;
	}

	.shift-day {
		break-inside: avoid;
		page-break-inside: avoid;
	}

	dl {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
		gap: 0.5rem 1rem;
		margin: 0.5rem 0 0;
	}

	dt {
		font-size: 0.75rem;
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	dd {
		margin: 0;
	}

	.ring-table {
		width: 100%;
		table-layout: fixed;
		border-collapse: collapse;
		margin-top: 0.5rem;
		overflow: visible;
	}

	.ring-table th,
	.ring-table td {
		border-bottom: 1px solid #e7e5e4;
		padding: 0.35rem 0.25rem;
		text-align: left;
		vertical-align: top;
		overflow-wrap: anywhere;
		word-break: break-word;
	}

	.hours-track {
		display: flex;
		width: 100%;
		height: 0.7rem;
		background: #e7e5e4;
		margin-top: 0.35rem;
	}

	.bar {
		display: block;
		height: 100%;
		min-width: 0;
	}

	.bar-regular {
		background: #44403c;
	}

	.bar-overtime {
		background: #1d4ed8;
	}

	.bar-penalty {
		background: #b45309;
	}

	.bar-extended {
		background: #7c2d12;
	}

	.bar-text,
	.source-line {
		margin: 0.35rem 0 0;
	}

	.disclaimer {
		margin-top: 1.25rem;
		border-top: 1px solid #d6d3d1;
		padding-top: 0.75rem;
	}

	@media (max-width: 720px) {
		.shift-report-sheet {
			padding: 0.75rem 0.75rem 2rem;
		}

		.ring-table,
		.ring-table thead,
		.ring-table tbody,
		.ring-table tr,
		.ring-table th,
		.ring-table td {
			display: block;
			width: 100%;
		}

		.ring-table thead {
			display: none;
		}

		.ring-table tr {
			padding: 0.35rem 0;
			border-bottom: 1px solid #e7e5e4;
		}

		.ring-table td {
			border: 0;
			padding: 0.15rem 0;
		}

		.ring-table td[data-label]::before {
			content: attr(data-label) ': ';
			font-weight: 600;
		}

		dl {
			grid-template-columns: 1fr;
		}
	}

	@media print {
		.shift-report-sheet {
			position: static;
			overflow: visible;
			background: #ffffff;
			color: #1c1917;
			padding: 0;
		}

		.report-controls {
			display: none !important;
		}

		.shift-report {
			max-width: none;
			border: 0;
			padding: 0;
			background: #ffffff;
			color: #1c1917;
		}

		.shift-day {
			break-inside: avoid;
			page-break-inside: avoid;
		}

		.ring-table {
			table-layout: fixed;
			width: 100%;
			overflow: visible;
		}

		.ring-table tr,
		.hours-summary {
			break-inside: avoid;
			page-break-inside: avoid;
		}
	}
</style>
