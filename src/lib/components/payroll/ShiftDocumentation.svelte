<script lang="ts">
	import {
		ACTIVITY_CATEGORIES,
		ACTIVITY_CATEGORY_LABEL,
		DISCREPANCY_STATUSES,
		DISCREPANCY_STATUS_LABEL,
		discrepancyDifference,
		eventTimePart,
		parseReportHours,
		type ActivityEntry,
		type TimekeepingDiscrepancy
	} from '$lib/payroll/documentation';
	import { formatHoursPair } from '$lib/payroll/report';

	let {
		date,
		weekStart,
		csrf,
		canWrite,
		entries,
		discrepancies,
		suggestedPersonal = null,
		error = ''
	}: {
		date: string;
		weekStart: string;
		csrf: string;
		canWrite: boolean;
		entries: ActivityEntry[];
		discrepancies: TimekeepingDiscrepancy[];
		suggestedPersonal?: string | null;
		error?: string;
	} = $props();

	let editingId = $state('');
	let category = $state('');
	let body = $state('');
	let eventTime = $state('');
	let includeNote = $state(true);
	let supervisorName = $state('');

	let discrepancyId = $state('');
	let personalHours = $state('');
	let officialHours = $state('');
	// Each day block creates its own form, so the shift date is the right initial value.
	// svelte-ignore state_referenced_locally
	let observedOn = $state(date);
	let description = $state('');
	let requestedCorrection = $state('');
	let status = $state<(typeof DISCREPANCY_STATUSES)[number]>('open');
	let includeDiscrepancy = $state(true);
	let discrepancySupervisor = $state('');

	const dayEntries = $derived(entries.filter((entry) => entry.shiftDate === date));
	const dayGaps = $derived(discrepancies.filter((entry) => entry.shiftDate === date));
	const liveDifference = $derived(
		formatHoursPair(
			discrepancyDifference(parseReportHours(personalHours), parseReportHours(officialHours))
		)
	);

	function editEntry(entry: ActivityEntry) {
		editingId = entry.id;
		category = entry.category ?? '';
		body = entry.body;
		eventTime = eventTimePart(entry.eventAt);
		includeNote = entry.includeInReport;
		supervisorName = entry.supervisorName ?? '';
	}

	function resetEntry() {
		editingId = '';
		category = '';
		body = '';
		eventTime = '';
		includeNote = true;
		supervisorName = '';
	}

	function editGap(entry: TimekeepingDiscrepancy) {
		discrepancyId = entry.id;
		personalHours = entry.personalUnits === null ? '' : (entry.personalUnits / 100).toFixed(2);
		officialHours = entry.officialUnits === null ? '' : (entry.officialUnits / 100).toFixed(2);
		observedOn = entry.observedOn;
		description = entry.description;
		requestedCorrection = entry.requestedCorrection;
		status = entry.status;
		includeDiscrepancy = entry.includeInReport;
		discrepancySupervisor = entry.supervisorName ?? '';
	}

	function resetGap() {
		discrepancyId = '';
		personalHours = '';
		officialHours = '';
		observedOn = date;
		description = '';
		requestedCorrection = '';
		status = 'open';
		includeDiscrepancy = true;
		discrepancySupervisor = '';
	}

	function useRecordedHours() {
		if (suggestedPersonal) personalHours = suggestedPersonal;
	}
</script>

<section class="shift-docs" aria-label="Shift notes and discrepancies">
	<h3>Shift notes</h3>
	<p class="docs-meta">
		Freeform tour notes stay on the time card. Entries here are optional, timestamped, and kept
		separate from pay calculations. A category is optional.
	</p>
	{#if !canWrite}
		<p class="docs-meta">Notes can be read here. Saving is unavailable in this session.</p>
	{/if}
	{#if error}
		<p class="docs-error" role="alert">{error}</p>
	{/if}
	<ul class="docs-list">
		{#each dayEntries as entry (entry.id)}
			<li>
				<p>
					<strong>{entry.category ? ACTIVITY_CATEGORY_LABEL[entry.category] : 'Note'}</strong>
					· event {entry.eventAt ?? 'time not set'} · written {entry.createdAt}
					{#if !entry.includeInReport}
						· excluded from reports
					{/if}
				</p>
				{#if entry.supervisorName}
					<p class="docs-meta">Supervisor: {entry.supervisorName}</p>
				{/if}
				<p>{entry.body}</p>
				{#if canWrite}
					<div class="docs-row">
						<button type="button" onclick={() => editEntry(entry)}>Edit</button>
						<form method="POST" action="?/deleteActivity">
							<input type="hidden" name="csrf" value={csrf} />
							<input type="hidden" name="week" value={weekStart} />
							<input type="hidden" name="shiftDate" value={date} />
							<input type="hidden" name="id" value={entry.id} />
							<button type="submit">Remove</button>
						</form>
					</div>
				{/if}
			</li>
		{/each}
	</ul>
	{#if canWrite}
		<form method="POST" action="?/saveActivity" class="docs-form">
			<input type="hidden" name="csrf" value={csrf} />
			<input type="hidden" name="week" value={weekStart} />
			<input type="hidden" name="shiftDate" value={date} />
			<input type="hidden" name="id" value={editingId} />
			<div class="docs-grid">
				<label>
					Category
					<select name="category" bind:value={category}>
						<option value="">No category</option>
						{#each ACTIVITY_CATEGORIES as item (item)}
							<option value={item}>{ACTIVITY_CATEGORY_LABEL[item]}</option>
						{/each}
					</select>
				</label>
				<label>
					Event time
					<input name="eventTime" type="time" bind:value={eventTime} />
				</label>
			</div>
			<label>
				Note
				<textarea name="body" rows="3" maxlength="500" bind:value={body} required></textarea>
			</label>
			<label>
				Supervisor name
				<input name="supervisorName" type="text" maxlength="80" bind:value={supervisorName} />
			</label>
			<label class="docs-check">
				<input type="checkbox" name="includeInReport" value="yes" bind:checked={includeNote} />
				Include in reports
			</label>
			<div class="docs-row">
				<button type="submit">{editingId ? 'Update note' : 'Add note'}</button>
				{#if editingId}
					<button type="button" onclick={resetEntry}>Cancel edit</button>
				{/if}
			</div>
		</form>
	{/if}

	<h3>Timekeeping discrepancy</h3>
	<p class="docs-meta">
		Optional. Enter the hours you recorded and the hours officially reported. The difference is
		calculated from those two figures. Leave a figure blank when you do not have it. This does not
		decide whether a contract was violated.
	</p>
	{#each dayGaps as gap (gap.id)}
		<article class="docs-gap">
			<p>
				{DISCREPANCY_STATUS_LABEL[gap.status]} · observed {gap.observedOn}
				{#if !gap.includeInReport}
					· excluded from reports
				{/if}
			</p>
			<p>
				Personally recorded
				{gap.personalUnits === null ? 'not entered' : (gap.personalUnits / 100).toFixed(2)} · officially
				reported
				{gap.officialUnits === null ? 'not entered' : (gap.officialUnits / 100).toFixed(2)}
			</p>
			{#if gap.description}<p>{gap.description}</p>{/if}
			{#if gap.requestedCorrection}<p>Requested correction: {gap.requestedCorrection}</p>{/if}
			{#if canWrite}
				<div class="docs-row">
					<button type="button" onclick={() => editGap(gap)}>Edit</button>
					<form method="POST" action="?/deleteDiscrepancy">
						<input type="hidden" name="csrf" value={csrf} />
						<input type="hidden" name="week" value={weekStart} />
						<input type="hidden" name="shiftDate" value={date} />
						<input type="hidden" name="id" value={gap.id} />
						<button type="submit">Remove</button>
					</form>
				</div>
			{/if}
		</article>
	{/each}
	{#if canWrite}
		<form method="POST" action="?/saveDiscrepancy" class="docs-form">
			<input type="hidden" name="csrf" value={csrf} />
			<input type="hidden" name="week" value={weekStart} />
			<input type="hidden" name="shiftDate" value={date} />
			<input type="hidden" name="id" value={discrepancyId} />
			<div class="docs-grid">
				<label>
					Personally recorded hours
					<input
						name="personalHours"
						type="text"
						inputmode="decimal"
						maxlength="8"
						placeholder={suggestedPersonal ?? '8.00'}
						bind:value={personalHours}
					/>
				</label>
				<label>
					Officially reported hours
					<input
						name="officialHours"
						type="text"
						inputmode="decimal"
						maxlength="8"
						placeholder="Not entered"
						bind:value={officialHours}
					/>
				</label>
			</div>
			{#if suggestedPersonal}
				<button type="button" onclick={useRecordedHours}>
					Use recorded net {suggestedPersonal}
				</button>
			{/if}
			<p class="docs-meta">
				Difference: {liveDifference
					? `${liveDifference.decimal} (${liveDifference.hoursMinutes})`
					: 'Not calculated'}
			</p>
			<label>
				Date observed
				<input name="observedOn" type="date" bind:value={observedOn} required />
			</label>
			<label>
				Description
				<textarea name="description" rows="2" maxlength="500" bind:value={description}></textarea>
			</label>
			<label>
				Requested correction
				<textarea
					name="requestedCorrection"
					rows="2"
					maxlength="500"
					bind:value={requestedCorrection}></textarea>
			</label>
			<label>
				Status
				<select name="status" bind:value={status}>
					{#each DISCREPANCY_STATUSES as item (item)}
						<option value={item}>{DISCREPANCY_STATUS_LABEL[item]}</option>
					{/each}
				</select>
			</label>
			<label>
				Supervisor name
				<input
					name="supervisorName"
					type="text"
					maxlength="80"
					bind:value={discrepancySupervisor}
				/>
			</label>
			<label class="docs-check">
				<input
					type="checkbox"
					name="includeInReport"
					value="yes"
					bind:checked={includeDiscrepancy}
				/>
				Include in reports
			</label>
			<div class="docs-row">
				<button type="submit">{discrepancyId ? 'Update discrepancy' : 'Save discrepancy'}</button>
				{#if discrepancyId}
					<button type="button" onclick={resetGap}>Cancel edit</button>
				{/if}
			</div>
		</form>
	{/if}
</section>

<style>
	.shift-docs {
		margin-top: 1rem;
		display: grid;
		gap: 0.75rem;
	}

	.shift-docs h3 {
		margin: 0;
		font-size: 0.95rem;
	}

	.docs-meta,
	.docs-list,
	.docs-gap,
	.docs-form {
		margin: 0;
	}

	.docs-meta {
		color: var(--text-secondary, #57534e);
		font-size: 0.85rem;
	}

	.docs-error {
		color: var(--danger, #9f1239);
	}

	.docs-list {
		padding-left: 1.1rem;
		display: grid;
		gap: 0.75rem;
	}

	.docs-form,
	.docs-gap {
		display: grid;
		gap: 0.5rem;
	}

	.docs-grid {
		display: grid;
		gap: 0.5rem;
	}

	@media (min-width: 40rem) {
		.docs-grid {
			grid-template-columns: 1fr 1fr;
		}
	}

	label {
		display: grid;
		gap: 0.25rem;
		font-size: 0.85rem;
	}

	textarea,
	input,
	select {
		width: 100%;
		max-width: 100%;
		font: inherit;
	}

	.docs-check {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}

	.docs-check input {
		width: auto;
	}

	.docs-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
	}

	.docs-row form {
		margin: 0;
	}

	button {
		margin: 0;
	}
</style>
