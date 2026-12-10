<script lang="ts">
	import {
		formatPostalHours,
		GRIEVANCE_STATUSES,
		GRIEVANCE_STATUS_LABEL,
		paidUnitsFromTour,
		parsePostalDuration,
		validateCrossCraftEntry
	} from '$lib/payroll/cross-craft';
	import ShiftDocumentation from '$lib/components/payroll/ShiftDocumentation.svelte';
	import ShiftReportSheet from '$lib/components/payroll/ShiftReportSheet.svelte';
	import {
		buildWeeklyProgress,
		dayPayClasses,
		formatHourUnits,
		payClassMetrics,
		secondaryPayTotals
	} from '$lib/payroll/weekly-progress';

	let { data, form } = $props();
	const payroll = $derived(data.gate === 'open' ? data.payroll : null);
	const view = $derived(
		payroll && (payroll.status === 'ok' || payroll.status === 'empty') ? payroll.view : null
	);

	const weeklyPeak = $derived(
		Math.max(
			1,
			...(view?.weeklyChart.map((point) => Math.max(point.grossCents, point.averageCents)) ?? [1])
		)
	);
	const annualPeak = $derived(
		Math.max(1, ...(view?.annualChart.map((point) => point.cents) ?? [1]))
	);
	const weeklyWidth = $derived(Math.max((view?.weeklyChart.length ?? 0) * 36, 280));
	const annualWidth = $derived(Math.max((view?.annualChart.length ?? 0) * 36, 280));
	const weekly = $derived(view?.weeklyDashboard ?? null);
	const workspace = $derived(data.workspace);
	const activeTab = $derived(workspace?.tab ?? 'timecard');
	const weekParam = (start: string) => `?view=timecard&week=${start}`;
	const prevWeekHref = $derived(
		weekly
			? weekParam(
					new Date(new Date(`${weekly.serviceWeekStart}T00:00:00Z`).getTime() - 7 * 86_400_000)
						.toISOString()
						.slice(0, 10)
				)
			: '?view=timecard'
	);
	const nextWeekHref = $derived(
		weekly
			? weekParam(
					new Date(new Date(`${weekly.serviceWeekStart}T00:00:00Z`).getTime() + 7 * 86_400_000)
						.toISOString()
						.slice(0, 10)
				)
			: '?view=timecard'
	);
	const currentWeekHref = $derived('?view=timecard');
	const weekProgress = $derived(buildWeeklyProgress(weekly?.thresholds.progressUnits ?? 0));
	const primaryPayMetrics = $derived(payClassMetrics(weekly?.totals ?? []));
	const extraPayTotals = $derived(secondaryPayTotals(weekly?.totals ?? []));

	function bar(cents: number, peak: number): number {
		if (cents <= 0) return 0;
		return Math.max(2, (cents / peak) * 120);
	}

	function lineY(cents: number, peak: number): number {
		return 128 - bar(cents, peak);
	}

	let entryDate = $state('');
	let amazonChecked = $state(false);
	let unpaidLunch = $state(false);
	let beginTour = $state('');
	let endTour = $state('');
	let lunchMinutesInput = $state('');
	let crossCraft = $state(false);
	let crossCraftScope = $state<'full' | 'partial'>('full');
	let ruralHours = $state('');
	let tourClientError = $state('');
	let editClientError = $state('');
	let crossCraftEdit = $state<Record<string, boolean>>({});
	let entryMiles = $state('');
	let entryWeight = $state('');
	let publishPublic = $state(false);
	let seededDefaults = $state(false);
	let expandedDay = $state('');
	let reportOpen = $state(false);
	let reportKind = $state<'shift' | 'week' | 'period'>('week');
	let reportDate = $state('');
	let focusedDay = $state('');
	const reportCatalog = $derived(
		payroll && (payroll.status === 'ok' || payroll.status === 'empty')
			? payroll.reportCatalog
			: null
	);

	function toggleExpandedDay(date: string) {
		expandedDay = expandedDay === date ? '' : date;
	}

	function openReport(kind: 'shift' | 'week' | 'period', date = '') {
		reportKind = kind;
		reportDate =
			date || weekly?.days.find((day) => day.workedHours)?.date || weekly?.serviceWeekStart || '';
		reportOpen = true;
	}

	function recordedNet(date: string): string | null {
		const day = reportCatalog?.days.find((item) => item.date === date);
		if (!day || day.netUnits === null || day.hoursSource === 'non-working') return null;
		return formatHourUnits(day.netUnits);
	}

	$effect(() => {
		const day = data.focusDay;
		if (!day || day === focusedDay) return;
		focusedDay = day;
		if (weekly?.days.some((item) => item.date === day)) expandedDay = day;
	});

	/** Present "Sat 12-05" as a weekday and a numeric date. The label source stays the same. */
	function dayLabelParts(label: string): { weekday: string; date: string } {
		const splitAt = label.indexOf(' ');
		if (splitAt === -1) return { weekday: label, date: '' };
		return { weekday: label.slice(0, splitAt), date: label.slice(splitAt + 1) };
	}

	/** A new Sunday entry starts with Amazon delivery checked. Any other day starts clear. */
	function sundayDefault(date: string): boolean {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
		const [year, month, day] = date.split('-').map(Number);
		return new Date(Date.UTC(year, month - 1, day)).getUTCDay() === 0;
	}

	function onEntryDateInput(event: Event) {
		const value = (event.currentTarget as HTMLInputElement).value;
		entryDate = value;
		amazonChecked = sundayDefault(value);
	}

	function onEntryMilesInput(event: Event) {
		entryMiles = (event.currentTarget as HTMLInputElement).value;
	}

	function onEntryWeightInput(event: Event) {
		entryWeight = (event.currentTarget as HTMLInputElement).value;
	}

	function onPublishToggle(event: Event) {
		publishPublic = (event.currentTarget as HTMLInputElement).checked;
	}

	/** Form value for an optional number. Null stays blank — never stringified as 0. */
	const ruralPreview = $derived.by(() => {
		if (!crossCraft) return null;
		const paid = paidUnitsFromTour(beginTour, endTour, unpaidLunch, lunchMinutesInput);
		if (paid === null) return null;
		if (crossCraftScope === 'full') return { rural: formatPostalHours(paid), city: '0.00' };
		const rural = parsePostalDuration(ruralHours);
		if (rural === null || rural <= 0 || rural > paid) return null;
		return { rural: formatPostalHours(rural), city: formatPostalHours(paid - rural) };
	});

	function readCrossCraft(form: HTMLFormElement) {
		const data = new FormData(form);
		const text = (name: string) => {
			const value = data.get(name);
			return typeof value === 'string' ? value : '';
		};
		return {
			enabled: data.get('crossCraft') === 'on',
			scope: text('crossCraftScope'),
			ruralHours: text('crossCraftRuralHours'),
			notes: text('crossCraftNotes'),
			multiplier: text('crossCraftMultiplier'),
			status: text('crossCraftStatus'),
			awarded: text('crossCraftAwarded'),
			paid: text('crossCraftPaid'),
			paymentDate: text('crossCraftPaymentDate'),
			paymentPayPeriod: text('crossCraftPaymentPeriod')
		};
	}

	function onTourSubmit(event: SubmitEvent) {
		const form = event.currentTarget;
		if (!(form instanceof HTMLFormElement)) return;
		const paid = paidUnitsFromTour(beginTour, endTour, unpaidLunch, lunchMinutesInput);
		const result = validateCrossCraftEntry(readCrossCraft(form), paid);
		if (!result.ok) {
			event.preventDefault();
			tourClientError = result.error;
			return;
		}
		tourClientError = '';
	}

	function onCrossCraftSubmit(event: SubmitEvent) {
		const form = event.currentTarget;
		if (!(form instanceof HTMLFormElement)) return;
		const raw = form.dataset.paidUnits ?? '';
		const paid = raw === '' ? null : Number(raw);
		const result = validateCrossCraftEntry(
			readCrossCraft(form),
			Number.isInteger(paid) ? paid : null
		);
		if (!result.ok) {
			event.preventDefault();
			editClientError = result.error;
			return;
		}
		editClientError = '';
	}

	function editEnabled(pageId: string, initial: boolean): boolean {
		return pageId in crossCraftEdit ? crossCraftEdit[pageId] === true : initial;
	}

	function optionalNumberValue(value: number | null): string {
		if (value === null || value === undefined) return '';
		if (!Number.isFinite(value)) return '';
		return String(value);
	}

	$effect(() => {
		if (seededDefaults || !data.entryDefaults) return;
		entryDate = data.entryDefaults.date;
		amazonChecked = data.entryDefaults.amazon;
		seededDefaults = true;
	});
</script>

<div class="payroll" class:report-open={reportOpen}>
	{#if payroll}
		<header class="intro">
			<form method="POST" action="?/logout" class="logout">
				<input type="hidden" name="csrf" value={data.csrf ?? ''} />
				<button type="submit">Log out</button>
			</form>
			<p class="kicker">// CARRIERCYCLE</p>
			<h1>Operational dashboard</h1>
		</header>

		{#if payroll.status === 'unconfigured'}
			<p class="notice" role="status">
				The payroll source is not configured. Hours are not treated as zero.
			</p>
		{:else if payroll.status === 'unavailable'}
			<p class="notice" role="status">The payroll record is temporarily unavailable.</p>
		{:else if view}
			{#if data.notice}
				<p class="form-status-ok no-print" role="status">{data.notice}</p>
			{/if}
			<nav class="view-tabs no-print" aria-label="Carrier workspace">
				<a
					href="?view=schedule"
					class:active={activeTab === 'schedule'}
					aria-current={activeTab === 'schedule' ? 'page' : undefined}>Schedule</a
				>
				<a
					href="?view=timecard"
					class:active={activeTab === 'timecard'}
					aria-current={activeTab === 'timecard' ? 'page' : undefined}>Timecard</a
				>
				<a
					href="?view=earnings"
					class:active={activeTab === 'earnings'}
					aria-current={activeTab === 'earnings' ? 'page' : undefined}>Earnings</a
				>
			</nav>

			{#if workspace && activeTab === 'schedule'}
				<section class="panel compact-dashboard" aria-label="Schedule calendar">
					<div class="compact-head">
						<div>
							<p class="kicker">SCHEDULE // {workspace.scheduleMode}</p>
							<h1>{workspace.monthLabel}</h1>
						</div>
						<nav class="week-nav" aria-label="Month navigation">
							<a
								href={`?view=schedule&month=${String(workspace.prevMonth.year)}-${String(workspace.prevMonth.month).padStart(2, '0')}`}
								>Prev</a
							>
							<a href={`?view=schedule&month=${workspace.today.slice(0, 7)}&day=${workspace.today}`}
								>Today</a
							>
							<a
								href={`?view=schedule&month=${String(workspace.nextMonth.year)}-${String(workspace.nextMonth.month).padStart(2, '0')}`}
								>Next</a
							>
						</nav>
					</div>
					{#if workspace.reminders.length > 0}
						<ul class="reminder-list">
							{#each workspace.reminders as reminder (reminder.requestId + reminder.kind)}
								<li>{reminder.message}</li>
							{/each}
						</ul>
					{/if}
					<div class="cal-grid" role="grid" aria-label={workspace.monthLabel}>
						{#each ['Sa', 'Su', 'Mo', 'Tu', 'We', 'Th', 'Fr'] as dow (dow)}
							<span class="cal-dow">{dow}</span>
						{/each}
						{#each workspace.cells as cell (cell.date)}
							<a
								class="cal-cell"
								class:out={!cell.inMonth}
								class:today={cell.isToday}
								class:nsd={cell.scheduled === 'scheduled-off'}
								class:work={cell.scheduled === 'scheduled-work'}
								class:selected={workspace.selected?.date === cell.date}
								href={`?view=schedule&month=${workspace.year}-${String(workspace.month).padStart(2, '0')}&day=${cell.date}`}
							>
								<span class="cal-num">{cell.date.slice(8)}</span>
								<span class="cal-marks">
									{#if cell.holiday}H{/if}{#if cell.payday}P{/if}
									{#if cell.workedHours}{cell.workedHours}{/if}
								</span>
								<span class="cal-assign">{cell.assignmentLabel.slice(0, 1)}</span>
							</a>
						{/each}
					</div>
					{#if workspace.selected}
						<div class="day-detail schedule-detail">
							<p class="meta">{workspace.selected.date}</p>
							<dl class="day-facts">
								<div>
									<dt>Scheduled</dt>
									<dd>{workspace.selected.scheduled}</dd>
								</div>
								<div>
									<dt>Attendance</dt>
									<dd>{workspace.selected.attendance}</dd>
								</div>
								<div>
									<dt>Assignment</dt>
									<dd>{workspace.selected.assignmentLabel}</dd>
								</div>
								<div>
									<dt>Hours</dt>
									<dd>{workspace.selected.workedHours ?? '—'}</dd>
								</div>
							</dl>
							{#if data.canWriteCycle}
								<form method="POST" action="?/saveScheduleDay" class="inline-forms">
									<input type="hidden" name="csrf" value={data.csrf ?? ''} />
									<input type="hidden" name="date" value={workspace.selected.date} />
									<button type="submit" name="scheduled" value="scheduled-work">Mark work</button>
									<button type="submit" name="scheduled" value="scheduled-off">Mark NSD</button>
								</form>
								<form method="POST" action="?/saveAttendance" class="inline-forms">
									<input type="hidden" name="csrf" value={data.csrf ?? ''} />
									<input type="hidden" name="date" value={workspace.selected.date} />
									<button type="submit" name="attendance" value="confirmed-off">Day off</button>
									<button type="submit" name="attendance" value="worked">Worked</button>
									<button type="submit" name="attendance" value="unknown">Clear</button>
								</form>
							{/if}
							{#if data.canWriteEntries}
								<p class="meta">
									<a href={`?view=timecard&day=${workspace.selected.date}`}>Enter tour rings →</a>
								</p>
							{/if}
							{#if form?.cycleError}
								<p class="form-status-error" role="alert">{form.cycleError}</p>
							{/if}
						</div>
					{/if}
				</section>
			{/if}

			{#if activeTab === 'timecard'}
				<section
					class="panel compact-dashboard timecard-surface"
					id="weekly-timecard"
					aria-label="Weekly dashboard"
				>
					<div class="compact-head">
						<div class="timecard-heading">
							<p class="kicker">VIRTUAL TIMECARD</p>
							<h1>Pay period {weekly?.payPeriodNumber} // week {weekly?.payPeriodWeek}</h1>
							<p class="meta">Sat {weekly?.serviceWeekStart} – Fri {weekly?.serviceWeekEnd}</p>
							{#if workspace}
								<p class="meta">
									Assignment:
									{workspace.assignmentForWeek.find((row) => row.date === workspace.today)?.label ??
										workspace.assignmentForWeek[0]?.label ??
										'—'}
								</p>
							{/if}
							<div class="report-actions no-print">
								<button type="button" onclick={() => openReport('week')}>Share week</button>
								<button type="button" onclick={() => openReport('period')}>Share period</button>
							</div>
						</div>
					</div>
					<nav class="timecard-week-nav no-print" aria-label="Service week navigation">
						<a
							class="timecard-week-nav__btn"
							href={prevWeekHref}
							aria-label="Previous service week"
						>
							<span class="timecard-week-nav__chev" aria-hidden="true">‹</span>
							<span>Prev</span>
						</a>
						<a
							class="timecard-week-nav__btn"
							class:is-current={weekly?.selectedIsCurrent}
							href={currentWeekHref}
							aria-label="Current service week"
							aria-current={weekly?.selectedIsCurrent ? 'page' : undefined}
						>
							Current
						</a>
						<a class="timecard-week-nav__btn" href={nextWeekHref} aria-label="Next service week">
							<span>Next</span>
							<span class="timecard-week-nav__chev" aria-hidden="true">›</span>
						</a>
					</nav>
					<dl class="stats compact-stats timecard-hero-stats">
						<div>
							<dt>{weekly?.partialTotals ? 'Partial hours' : 'Weekly hours'}</dt>
							<dd>{weekly?.weekHours ?? 'Incomplete'}</dd>
						</div>
						<div>
							<dt>{weekly?.partialTotals ? 'Partial gross' : 'Weekly gross'}</dt>
							<dd>{weekly?.weekGross ?? 'Incomplete'}</dd>
						</div>
						<div>
							<dt>Biweekly gross</dt>
							<dd>{weekly?.payPeriodGross ?? 'Needs history'}</dd>
						</div>
						<div>
							<dt>Annualized</dt>
							<dd>{view.annual ?? 'Needs a finished week'}</dd>
						</div>
					</dl>
					{#if weekly?.partialNote}
						<p class="partial-note" role="status">{weekly.partialNote}</p>
					{/if}
					{#if weekly?.payPeriodCrossCraft}
						<section class="cross-craft-summary" aria-label="Cross-craft grievance">
							<h2>Crossed crafts — Rural</h2>
							<p class="meta">
								Potential remedy only. It is not included in contractual gross. A recorded award
								replaces the estimate. Paid amounts stay on the paycheck and are not added again.
								Payment date is not the work date.
							</p>
							<dl>
								<div>
									<dt>Occurrences</dt>
									<dd>{weekly.payPeriodCrossCraft.occurrences}</dd>
								</div>
								<div>
									<dt>Rural hours</dt>
									<dd>{weekly.payPeriodCrossCraft.ruralHours}</dd>
								</div>
								<div>
									<dt>Potential grievance compensation</dt>
									<dd>{weekly.payPeriodCrossCraft.potential}</dd>
								</div>
								<div>
									<dt>Pending compensation</dt>
									<dd>{weekly.payPeriodCrossCraft.pending}</dd>
								</div>
								<div>
									<dt>Awarded compensation</dt>
									<dd>{weekly.payPeriodCrossCraft.awarded}</dd>
								</div>
								<div>
									<dt>Paid compensation</dt>
									<dd>{weekly.payPeriodCrossCraft.paid}</dd>
								</div>
								<div>
									<dt>Projected contractual gross</dt>
									<dd>{weekly.payPeriodCrossCraft.contractualGross ?? 'Needs history'}</dd>
								</div>
								<div>
									<dt>Potential gross</dt>
									<dd>{weekly.payPeriodCrossCraft.potentialGross ?? 'Needs history'}</dd>
								</div>
							</dl>
							<ul class="cross-craft-lines">
								{#each weekly.payPeriodCrossCraft.lines as line, index (`${line.date}-${index}`)}
									<li>
										<p>
											{line.date} · {line.status} · paid {line.paidHours} · rural {line.ruralHours} ·
											city {line.cityHours}
										</p>
										<p>
											Base {line.baseRate} · estimated {line.estimated}
											{#if line.awarded}
												· awarded {line.awarded}
											{/if}
											{#if line.paid}
												· paid {line.paid}
											{/if}
											{#if line.paymentDate}
												· payment date {line.paymentDate}
											{/if}
											{#if line.paymentPayPeriod}
												· {line.paymentPayPeriod}
											{/if}
										</p>
										{#if line.notes}
											<p>{line.notes}</p>
										{/if}
										{#if line.invalidReason}
											<p class="form-status-error">{line.invalidReason}</p>
										{/if}
									</li>
								{/each}
							</ul>
						</section>
					{/if}
					<div class="threshold no-print">
						<div class="threshold-zone" data-zone={weekProgress.zone}>
							<span class="threshold-zone__label">{weekProgress.zoneLabel}</span>
							{#if weekProgress.overScale}
								<span class="threshold-zone__overflow">+{weekProgress.overflowHours} past 60</span>
							{/if}
						</div>
						<div
							class="threshold-bar"
							class:is-over-scale={weekProgress.overScale}
							role="img"
							aria-label={`Weekly cumulative hours ${weekProgress.hours}. ${weekProgress.zoneLabel}. Markers at 40, 56, and 60 hours.`}
						>
							{#each weekProgress.segments as segment (segment.id)}
								<span
									class={`threshold-seg threshold-seg--${segment.zone}`}
									style={`flex-basis:${segment.trackPercent}%`}
									title={`${segment.label} hours`}
								>
									<span class="threshold-seg__fill" style={`width:${segment.filledPercent}%`}
									></span>
								</span>
							{/each}
							<span
								class="threshold-needle"
								style={`left:${weekProgress.positionPercent}%`}
								aria-hidden="true"
							></span>
							<span class="mark mark-40" aria-hidden="true">40</span>
							<span class="mark mark-56" aria-hidden="true">56</span>
							<span class="mark mark-60" aria-hidden="true">60</span>
						</div>
						<p class="meta threshold-meta">
							Cumulative hours: {weekly?.weekHours ?? weekProgress.hours}.
							{#if weekly?.thresholds.next}
								{weekly.thresholds.next.remaining} until {weekly.thresholds.next.label}.
							{:else}
								Above 60.00 hours
								{#if weekProgress.overScale}
									(showing +{weekProgress.overflowHours} beyond the track).
								{:else}
									.
								{/if}
							{/if}
							{#if weekly?.thresholds.decemberPenaltyExcluded}
								December: 56-60 hours stay at overtime unless daily rules push higher.
							{/if}
						</p>
						<p class="sr-only">
							Weekly cumulative thresholds are presentation markers. Daily overtime, penalty
							overtime, and holiday exceptions still follow the payroll calculation engine.
						</p>
					</div>
					<div class="pay-breakdown" aria-label="Weekly pay classifications">
						{#each primaryPayMetrics as metric (metric.kind)}
							<div class={`pay-metric pay-metric--${metric.kind}`}>
								<span class="pay-metric__swatch" aria-hidden="true"></span>
								<span class="pay-metric__label">{metric.label}</span>
								<span class="pay-metric__hours">{metric.hours}</span>
							</div>
						{/each}
					</div>
					{#if extraPayTotals.length > 0}
						<div class="pay-extras" aria-label="Additional compensation">
							{#each extraPayTotals as total (total.label)}
								<span>{total.label}: {total.hours}</span>
							{/each}
						</div>
					{/if}
					<div class="table-scroll">
						<table class="week-table">
							<caption>Hours and gross for each day this week.</caption>
							<thead>
								<tr>
									<th scope="col" class="day-col">Day</th>
									<th scope="col">BT</th>
									<th scope="col">ET</th>
									<th scope="col">Hours</th>
									<th scope="col">Cum.</th>
									<th scope="col">Gross</th>
								</tr>
							</thead>
							<tbody>
								{#each weekly?.days ?? [] as day (day.date)}
									{@const classes = dayPayClasses(day.timeline)}
									{@const parts = dayLabelParts(day.label)}
									<!-- The date button is the keyboard control. Row clicks cover the other cells; the button stops the event so a click cannot toggle twice. -->
									<tr
										class="day-summary"
										class:is-open={expandedDay === day.date}
										onclick={() => toggleExpandedDay(day.date)}
									>
										<td class="day-cell">
											<button
												type="button"
												class="day-toggle"
												aria-expanded={expandedDay === day.date}
												aria-controls={`day-detail-${day.date}`}
												onclick={(event) => {
													event.stopPropagation();
													toggleExpandedDay(day.date);
												}}
											>
												<span class="day-name"
													><span class="day-weekday">{parts.weekday + ' '}</span><br
														class="day-break"
													/><span class="day-num">{parts.date}</span></span
												>
												{#if day.hasPrivateNote}
													<span class="note-flag" title="Private note" aria-label="Private note"
														>⚑</span
													>
												{/if}
												{#if day.warning}
													<span class="warn-chip" title={day.warningDetail ?? day.warning}>!</span>
												{/if}
											</button>
											{#if classes.length > 0}
												<span class="day-pay-chips" aria-label="Pay classifications earned">
													{#each classes as payClass (payClass.kind)}
														<span
															class={`day-pay-chip day-pay-chip--${payClass.kind}`}
															title={payClass.label}
														>
															<span class="sr-only">{payClass.label}</span>
														</span>
													{/each}
												</span>
											{/if}
										</td>
										<td>{day.start ?? (day.warning ? '·' : '—')}</td>
										<td>{day.end ?? (day.warning ? '·' : '—')}</td>
										<td>{day.workedHours ?? (day.warning ? '·' : '—')}</td>
										<td>{day.cumulativeHours ?? (day.warning ? '·' : '—')}</td>
										<td>{day.gross ?? (day.warning ? '·' : '—')}</td>
									</tr>
									{#if expandedDay === day.date}
										<tr class="day-detail-row" id={`day-detail-${day.date}`}>
											<td colspan="6">
												<div class="day-detail">
													<div class="report-actions no-print">
														<button type="button" onclick={() => openReport('shift', day.date)}>
															Share shift
														</button>
													</div>
													{#if day.warning && day.warningDetail}
														<p class="day-warn" role="status">
															<span class="warn-chip">!</span>
															{day.warning}: {day.warningDetail}
														</p>
													{/if}
													<dl class="day-facts">
														<div>
															<dt>Begin Tour</dt>
															<dd>{day.start ?? 'Missing'}</dd>
														</div>
														<div>
															<dt>End Tour</dt>
															<dd>{day.end ?? 'Missing'}</dd>
														</div>
														<div>
															<dt>Unpaid meal</dt>
															<dd>
																{#if day.mealHours === null}
																	—
																{:else if day.mealHours === '0.00'}
																	None
																{:else}
																	{day.mealHours}h
																	{#if day.lunchMinutes !== null && day.lunchMinutes !== 0}
																		<span class="meta">({day.lunchMinutes} min field)</span>
																	{/if}
																{/if}
															</dd>
														</div>
														<div>
															<dt>Working hours</dt>
															<dd>{day.workedHours ?? 'Incomplete'}</dd>
														</div>
														<div>
															<dt>Weekly cumulative</dt>
															<dd>{day.cumulativeHours ?? 'Incomplete'}</dd>
														</div>
														<div>
															<dt>Amazon</dt>
															<dd>{day.amazon ? 'Yes' : 'No'}</dd>
														</div>
													</dl>
													{#if day.crossCraft}
														<section class="cross-craft-panel" aria-label="Cross-craft day">
															<h3>Crossed crafts — Rural</h3>
															<p class="meta">
																{day.crossCraft.occurrences}
																{day.crossCraft.occurrences === 1 ? 'assignment' : 'assignments'} · rural
																{day.crossCraft.ruralHours} · potential {day.crossCraft.potential} · pending
																{day.crossCraft.pending}
															</p>
															<ul class="cross-craft-lines">
																{#each day.crossCraft.lines as line, index (`${day.date}-${index}`)}
																	<li>
																		<p>
																			Paid {line.paidHours} · rural {line.ruralHours} · city {line.cityHours}
																			·
																			{line.status}
																		</p>
																		<p>Base {line.baseRate} · estimated {line.estimated}</p>
																		{#if line.awarded || line.paid || line.paymentDate || line.paymentPayPeriod}
																			<p>
																				{#if line.awarded}Awarded {line.awarded}{/if}
																				{#if line.paid}
																					· paid {line.paid}
																				{/if}
																				{#if line.paymentDate}
																					· payment date {line.paymentDate}
																				{/if}
																				{#if line.paymentPayPeriod}
																					· {line.paymentPayPeriod}
																				{/if}
																			</p>
																		{/if}
																		{#if line.notes}<p>{line.notes}</p>{/if}
																		{#if line.invalidReason}
																			<p class="form-status-error">{line.invalidReason}</p>
																		{/if}
																	</li>
																{/each}
															</ul>
														</section>
													{/if}
													{#if data.canWriteEntries && day.crossCraftForms.length > 0}
														{#each day.crossCraftForms as row (row.pageId)}
															<form
																method="POST"
																action="?/saveCrossCraft"
																class="entry-form cross-craft-panel"
																autocomplete="off"
																data-paid-units={row.paidUnits ?? ''}
																onsubmit={onCrossCraftSubmit}
															>
																<input type="hidden" name="csrf" value={data.csrf ?? ''} />
																<input type="hidden" name="pageId" value={row.pageId} />
																{#if weekly}
																	<input
																		type="hidden"
																		name="week"
																		value={weekly.serviceWeekStart}
																	/>
																{/if}
																<label class="check cross-craft-flag" for={`cross-${row.pageId}`}>
																	<input
																		id={`cross-${row.pageId}`}
																		name="crossCraft"
																		type="checkbox"
																		checked={editEnabled(row.pageId, row.enabled)}
																		onchange={(event) => {
																			crossCraftEdit[row.pageId] = (
																				event.currentTarget as HTMLInputElement
																			).checked;
																		}}
																	/>
																	<span>Crossed crafts — Rural</span>
																</label>
																{#if row.start}
																	<p class="meta">Tour {row.start}</p>
																{/if}
																{#if editEnabled(row.pageId, row.enabled)}
																	<fieldset class="cross-craft-scope">
																		<legend>How much of your shift?</legend>
																		<label class="cross-craft-choice">
																			<input
																				type="radio"
																				name="crossCraftScope"
																				value="full"
																				checked={row.scope !== 'partial'}
																			/>
																			<span>Entire shift</span>
																		</label>
																		<label class="cross-craft-choice">
																			<input
																				type="radio"
																				name="crossCraftScope"
																				value="partial"
																				checked={row.scope === 'partial'}
																			/>
																			<span>Part of shift</span>
																		</label>
																		<div class="field cross-craft-hours">
																			<label for={`rural-${row.pageId}`}>Rural hours</label>
																			<input
																				id={`rural-${row.pageId}`}
																				name="crossCraftRuralHours"
																				type="text"
																				inputmode="decimal"
																				value={row.ruralHours}
																				placeholder="2.00"
																				maxlength="8"
																				autocomplete="off"
																			/>
																		</div>
																	</fieldset>
																	<details class="cross-craft-more">
																		<summary>Grievance record</summary>
																		<div class="field">
																			<label for={`status-${row.pageId}`}>Status</label>
																			<select id={`status-${row.pageId}`} name="crossCraftStatus">
																				{#each GRIEVANCE_STATUSES as status (status)}
																					<option value={status} selected={row.status === status}>
																						{GRIEVANCE_STATUS_LABEL[status]}
																					</option>
																				{/each}
																			</select>
																		</div>
																		<div class="entry-grid journal-fields">
																			<div class="field">
																				<label for={`awarded-${row.pageId}`}>Awarded dollars</label>
																				<input
																					id={`awarded-${row.pageId}`}
																					name="crossCraftAwarded"
																					type="text"
																					inputmode="decimal"
																					value={row.awarded}
																					maxlength="16"
																					autocomplete="off"
																				/>
																			</div>
																			<div class="field">
																				<label for={`paid-${row.pageId}`}>Paid dollars</label>
																				<input
																					id={`paid-${row.pageId}`}
																					name="crossCraftPaid"
																					type="text"
																					inputmode="decimal"
																					value={row.paid}
																					maxlength="16"
																					autocomplete="off"
																				/>
																			</div>
																		</div>
																		<div class="entry-grid journal-fields">
																			<div class="field">
																				<label for={`pay-date-${row.pageId}`}>Payment date</label>
																				<input
																					id={`pay-date-${row.pageId}`}
																					name="crossCraftPaymentDate"
																					type="date"
																					value={row.paymentDate}
																				/>
																			</div>
																			<div class="field">
																				<label for={`pay-period-${row.pageId}`}>Pay period</label>
																				<input
																					id={`pay-period-${row.pageId}`}
																					name="crossCraftPaymentPeriod"
																					type="text"
																					value={row.paymentPayPeriod}
																					placeholder="2026-PP26"
																					maxlength="32"
																					autocomplete="off"
																				/>
																			</div>
																		</div>
																		<div class="field">
																			<label for={`notes-${row.pageId}`}
																				>Notes, no names or addresses</label
																			>
																			<input
																				id={`notes-${row.pageId}`}
																				name="crossCraftNotes"
																				type="text"
																				value={row.notes}
																				maxlength="280"
																				autocomplete="off"
																			/>
																		</div>
																		<div class="field">
																			<label for={`multiplier-${row.pageId}`}
																				>Remedy multiplier</label
																			>
																			<input
																				id={`multiplier-${row.pageId}`}
																				name="crossCraftMultiplier"
																				type="text"
																				inputmode="decimal"
																				value={row.multiplier}
																				maxlength="8"
																				autocomplete="off"
																			/>
																		</div>
																	</details>
																{/if}
																{#if editClientError}
																	<p class="form-status-error" role="alert">{editClientError}</p>
																{/if}
																{#if form?.crossCraftError}
																	<p class="form-status-error" role="alert">
																		{form.crossCraftError}
																	</p>
																{/if}
																{#if editEnabled(row.pageId, row.enabled) || row.enabled}
																	<button type="submit">Save cross-craft</button>
																{/if}
															</form>
														{/each}
													{/if}
													{#if day.timeline.length > 0}
														<div
															class="day-timeline"
															role="img"
															aria-label="Daily paid-hour categories with 8, 10, and 12 hour markers"
														>
															<div class="day-timeline-track">
																{#each day.timeline as segment (segment.kind)}
																	<span
																		class={`seg seg-${segment.kind}`}
																		style={`width:${segment.widthPercent}%`}
																		title={`${segment.label} ${segment.hours}`}
																	></span>
																{/each}
																<span class="day-mark mark-8" title="8.00">8</span>
																<span class="day-mark mark-10" title="10.00">10</span>
																<span class="day-mark mark-12" title="12.00">12</span>
															</div>
															<ul class="timeline-legend">
																<li><span class="swatch seg-straight"></span> Straight</li>
																<li><span class="swatch seg-overtime"></span> OT</li>
																<li><span class="swatch seg-penalty"></span> Penalty</li>
																<li><span class="swatch seg-extended"></span> Extended</li>
															</ul>
														</div>
													{/if}
													{#if day.premiums.length > 0}
														<p class="premium-row">
															Overlapping premiums:
															{#each day.premiums as premium, index (premium.label)}
																{index > 0 ? ' · ' : ''}{premium.label}
																{premium.hours}
																{#if premium.gross}({premium.gross}){/if}
															{/each}
														</p>
													{/if}
													{#if day.payLines.length > 0}
														<table class="pay-lines">
															<caption>Pay lines for this day.</caption>
															<thead>
																<tr>
																	<th scope="col">Category</th>
																	<th scope="col">Hours</th>
																	<th scope="col">Rate</th>
																	<th scope="col">Gross</th>
																</tr>
															</thead>
															<tbody>
																{#each day.payLines as line (line.kind + line.rateNote)}
																	<tr>
																		<td>{line.label}</td>
																		<td>{line.hours}</td>
																		<td>{line.rateNote}</td>
																		<td>{line.gross}</td>
																	</tr>
																{/each}
															</tbody>
														</table>
													{:else if !day.complete && !day.warning}
														<p class="meta">No calculated pay categories for this day.</p>
													{/if}
													{#if data.canWriteEntries && day.fieldJournal}
														<section class="field-journal-edit" aria-label="Field Journal">
															<h3 class="private-notes-heading">Field Journal.</h3>
															<p class="meta">
																Updates miles, weight, and publication on this tour row. Clock rings
																and private notes stay as they are. Leave a field blank when it was
																not recorded.
															</p>
															<form
																method="POST"
																action="?/saveFieldJournal"
																class="entry-form field-journal-form"
																autocomplete="off"
															>
																<input type="hidden" name="csrf" value={data.csrf ?? ''} />
																<input
																	type="hidden"
																	name="pageId"
																	value={day.fieldJournal.pageId}
																/>
																{#if weekly}
																	<input
																		type="hidden"
																		name="week"
																		value={weekly.serviceWeekStart}
																	/>
																{/if}
																<div class="entry-grid journal-fields">
																	<div class="field">
																		<label for={`journal-miles-${day.date}`}>Miles walked</label>
																		<input
																			id={`journal-miles-${day.date}`}
																			name="miles"
																			type="text"
																			inputmode="decimal"
																			value={optionalNumberValue(day.fieldJournal.miles)}
																			maxlength="8"
																			autocomplete="off"
																		/>
																	</div>
																	<div class="field">
																		<label for={`journal-weight-${day.date}`}>Weight lbs</label>
																		<input
																			id={`journal-weight-${day.date}`}
																			name="weightLbs"
																			type="text"
																			inputmode="decimal"
																			value={optionalNumberValue(day.fieldJournal.weightLbs)}
																			maxlength="8"
																			autocomplete="off"
																		/>
																	</div>
																</div>
																<label class="check" for={`journal-publish-${day.date}`}>
																	<input
																		id={`journal-publish-${day.date}`}
																		name="publishPublic"
																		type="checkbox"
																		value="yes"
																		checked={day.fieldJournal.publishPublic}
																	/>
																	<span>Include in public Field Journal</span>
																</label>
																{#if form?.journalError}
																	<p class="form-status-error" role="alert">{form.journalError}</p>
																{/if}
																<button type="submit">Save Field Journal</button>
															</form>
														</section>
													{/if}
													{#if day.privateNotes.length > 0}
														<section class="private-notes" aria-label="Private Notes">
															<h3 class="private-notes-heading">Private Notes.</h3>
															<p class="meta">
																Documentation only — not used for clock rings or pay.
															</p>
															{#each day.privateNotes as note, noteIndex (note.pageId ?? `${day.date}-${noteIndex}`)}
																{#if data.canWriteEntries && note.pageId}
																	<form
																		method="POST"
																		action="?/savePrivateNote"
																		class="private-note-form"
																	>
																		<input type="hidden" name="csrf" value={data.csrf ?? ''} />
																		<input type="hidden" name="pageId" value={note.pageId} />
																		{#if weekly}
																			<input
																				type="hidden"
																				name="week"
																				value={weekly.serviceWeekStart}
																			/>
																		{/if}
																		<label class="private-note-label" for={`note-${note.pageId}`}>
																			{#if note.start}
																				Tour {note.start}
																			{:else}
																				Tour note
																			{/if}
																		</label>
																		<textarea
																			id={`note-${note.pageId}`}
																			name="note"
																			rows="3"
																			maxlength="2000"
																			autocomplete="off">{note.text}</textarea
																		>
																		<button type="submit">Save note</button>
																	</form>
																{:else if note.text}
																	{#if note.start}
																		<p class="meta">Tour {note.start}</p>
																	{/if}
																	<pre class="private-note-text">{note.text}</pre>
																{/if}
															{/each}
															{#if form?.noteError}
																<p class="form-status-error" role="alert">{form.noteError}</p>
															{/if}
														</section>
													{/if}
													<ShiftDocumentation
														date={day.date}
														weekStart={weekly?.serviceWeekStart ?? ''}
														csrf={data.csrf ?? ''}
														canWrite={data.canWriteCycle}
														entries={workspace?.activityLog ?? []}
														discrepancies={workspace?.discrepancies ?? []}
														suggestedPersonal={recordedNet(day.date)}
														error={form?.reportError ?? ''}
													/>
												</div>
											</td>
										</tr>
									{/if}
								{/each}
							</tbody>
						</table>
					</div>
				</section>

				<p class="print-only">
					Prepared from actual Begin Tour (BT) and End Tour (ET) rings for steward review. Hours and
					dollars are an estimate, not an official USPS record.
				</p>

				{#if data.canWriteEntries}
					<section class="panel entry-panel no-print" aria-labelledby="add-tour">
						<form
							method="POST"
							action="?/addEntry"
							class="entry-form"
							autocomplete="off"
							onsubmit={onTourSubmit}
						>
							<h2 id="add-tour">Add a tour</h2>
							<p class="meta">
								Enter rings as USPS decimals, for example 10.02 and 15.71. Adds one Carrier's Log
								row. Leave miles and weight blank when not recorded. New tours stay private unless
								you opt into the public Field Journal.
							</p>
							<input type="hidden" name="csrf" value={data.csrf ?? ''} />
							<input type="hidden" name="week" value={weekly?.serviceWeekStart ?? ''} />
							<input type="hidden" name="unpaidLunch" value={unpaidLunch ? 'yes' : 'no'} />
							<input type="hidden" name="publishPublic" value={publishPublic ? 'yes' : 'no'} />
							<div class="entry-grid">
								<div class="field">
									<label for="entry-date">Date</label>
									<input
										id="entry-date"
										name="date"
										type="date"
										value={entryDate}
										oninput={onEntryDateInput}
										required
									/>
								</div>
								<div class="field">
									<label for="entry-bt">Begin Tour (BT)</label>
									<input
										id="entry-bt"
										name="beginTour"
										type="text"
										inputmode="decimal"
										placeholder="10.02"
										maxlength="8"
										autocomplete="off"
										bind:value={beginTour}
										required
									/>
								</div>
								<div class="field">
									<label for="entry-et">End Tour (ET)</label>
									<input
										id="entry-et"
										name="endTour"
										type="text"
										inputmode="decimal"
										placeholder="15.71"
										maxlength="8"
										autocomplete="off"
										bind:value={endTour}
										required
									/>
								</div>
							</div>
							<div class="entry-grid journal-fields">
								<div class="field">
									<label for="entry-miles">Miles walked (optional)</label>
									<input
										id="entry-miles"
										name="miles"
										type="text"
										inputmode="decimal"
										value={entryMiles}
										oninput={onEntryMilesInput}
										maxlength="8"
										autocomplete="off"
									/>
								</div>
								<div class="field">
									<label for="entry-weight">Weight lbs (optional)</label>
									<input
										id="entry-weight"
										name="weightLbs"
										type="text"
										inputmode="decimal"
										value={entryWeight}
										oninput={onEntryWeightInput}
										maxlength="8"
										autocomplete="off"
									/>
								</div>
							</div>
							<label class="check" for="entry-publish">
								<input
									id="entry-publish"
									type="checkbox"
									checked={publishPublic}
									onchange={onPublishToggle}
								/>
								<span>Include in public Field Journal</span>
							</label>
							<label class="check" for="entry-amazon">
								<input
									id="entry-amazon"
									name="amazon"
									type="checkbox"
									bind:checked={amazonChecked}
								/>
								<span>Amazon delivery (Sunday starts checked)</span>
							</label>
							<label class="check cross-craft-flag" for="entry-cross-craft">
								<input
									id="entry-cross-craft"
									name="crossCraft"
									type="checkbox"
									bind:checked={crossCraft}
									onchange={(event) => {
										const input = event.target;
										if (input instanceof HTMLInputElement && input.checked) {
											crossCraftScope = 'full';
										}
									}}
								/>
								<span>Crossed crafts — Rural</span>
							</label>
							{#if crossCraft}
								<fieldset class="cross-craft-scope">
									<legend>How much of your shift?</legend>
									<label class="cross-craft-choice">
										<input
											type="radio"
											name="crossCraftScope"
											value="full"
											checked={crossCraftScope === 'full'}
											onchange={() => (crossCraftScope = 'full')}
										/>
										<span>Entire shift</span>
									</label>
									<label class="cross-craft-choice">
										<input
											type="radio"
											name="crossCraftScope"
											value="partial"
											checked={crossCraftScope === 'partial'}
											onchange={() => (crossCraftScope = 'partial')}
										/>
										<span>Part of shift</span>
									</label>
								</fieldset>
								{#if crossCraftScope === 'partial'}
									<div class="field">
										<label for="entry-rural-hours">Rural hours</label>
										<input
											id="entry-rural-hours"
											name="crossCraftRuralHours"
											type="text"
											inputmode="decimal"
											placeholder="2.00"
											maxlength="8"
											autocomplete="off"
											bind:value={ruralHours}
											required
										/>
									</div>
								{/if}
								{#if ruralPreview}
									<p class="meta">
										Rural {ruralPreview.rural} · city {ruralPreview.city}. Unpaid lunch is not
										included.
									</p>
								{:else if crossCraftScope === 'full'}
									<p class="meta">Rural hours follow paid work hours and exclude unpaid lunch.</p>
								{/if}
								<details class="cross-craft-more">
									<summary>Grievance record</summary>
									<div class="field">
										<label for="entry-cross-status">Status</label>
										<select id="entry-cross-status" name="crossCraftStatus">
											{#each GRIEVANCE_STATUSES as status (status)}
												<option value={status}>{GRIEVANCE_STATUS_LABEL[status]}</option>
											{/each}
										</select>
									</div>
									<div class="entry-grid journal-fields">
										<div class="field">
											<label for="entry-awarded">Awarded dollars</label>
											<input
												id="entry-awarded"
												name="crossCraftAwarded"
												type="text"
												inputmode="decimal"
												maxlength="16"
												autocomplete="off"
											/>
										</div>
										<div class="field">
											<label for="entry-paid">Paid dollars</label>
											<input
												id="entry-paid"
												name="crossCraftPaid"
												type="text"
												inputmode="decimal"
												maxlength="16"
												autocomplete="off"
											/>
										</div>
									</div>
									<div class="entry-grid journal-fields">
										<div class="field">
											<label for="entry-payment-date">Payment date</label>
											<input id="entry-payment-date" name="crossCraftPaymentDate" type="date" />
										</div>
										<div class="field">
											<label for="entry-payment-period">Pay period</label>
											<input
												id="entry-payment-period"
												name="crossCraftPaymentPeriod"
												type="text"
												placeholder="2026-PP26"
												maxlength="32"
												autocomplete="off"
											/>
										</div>
									</div>
									<div class="field">
										<label for="entry-cross-notes">Notes, no names or addresses</label>
										<input
											id="entry-cross-notes"
											name="crossCraftNotes"
											type="text"
											maxlength="280"
											autocomplete="off"
										/>
									</div>
									<div class="field">
										<label for="entry-multiplier">Remedy multiplier</label>
										<input
											id="entry-multiplier"
											name="crossCraftMultiplier"
											type="text"
											inputmode="decimal"
											placeholder="0.50"
											maxlength="8"
											autocomplete="off"
										/>
									</div>
								</details>
							{/if}
							<label class="check" for="entry-lunch">
								<input id="entry-lunch" type="checkbox" bind:checked={unpaidLunch} />
								<span>Unpaid lunch</span>
							</label>
							{#if unpaidLunch}
								<div class="lunch-details entry-grid">
									<div class="field">
										<label for="entry-lunch-minutes">Unpaid meal (min or 0.01h)</label>
										<input
											id="entry-lunch-minutes"
											name="lunchMinutes"
											type="text"
											inputmode="decimal"
											placeholder="30 or 0.01"
											maxlength="6"
											autocomplete="off"
											bind:value={lunchMinutesInput}
											required
										/>
									</div>
									<div class="field">
										<label for="entry-lunch-start">OL / lunch start (optional)</label>
										<input
											id="entry-lunch-start"
											name="lunchStart"
											type="text"
											inputmode="decimal"
											placeholder="12.00"
											maxlength="8"
											autocomplete="off"
										/>
									</div>
								</div>
							{:else}
								<p class="lunch-none meta">
									No unpaid lunch. The tour is paid start to finish and 0 lunch minutes are saved.
								</p>
							{/if}
							{#if tourClientError}
								<p class="form-status-error" role="alert">{tourClientError}</p>
							{/if}
							{#if form?.entryError}
								<p class="form-status-error" role="alert">{form.entryError}</p>
							{/if}
							<button type="submit">Add tour</button>
						</form>
					</section>
				{/if}
			{/if}

			{#if activeTab === 'earnings'}
				<section class="panel compact-dashboard no-print" aria-label="Earnings">
					<p class="kicker">EARNINGS</p>
					{#if view.annual === null}
						<p class="notice" role="status">
							No finished service week is documented yet. The current week is not annualized on its
							own.
						</p>
					{:else}
						<p class="total">
							<span class="total-value">{view.annual}</span>
							<span class="total-unit">projected annual gross</span>
						</p>
						<p class="estimate">Estimate. Not a guaranteed salary. {view.composition}</p>
					{/if}
					{#if view.reconciliationNote}
						<p class="estimate">{view.reconciliationNote}</p>
					{/if}
					{#if view.ruleNote}
						<p class="meta">{view.ruleNote}</p>
					{/if}
					{#if view.official}
						<section class="panel" aria-labelledby="official-statements">
							<h2 id="official-statements">Official statements</h2>
							<p class="span">
								Reported earnings for the imported pay periods. Sunday and night hours sit inside
								the working time and are not added again. Non-scheduled cross-foot hours are
								omitted.
							</p>
							<dl class="stats">
								<div>
									<dt>Gross</dt>
									<dd>{view.official.gross}</dd>
								</div>
								<div>
									<dt>Net</dt>
									<dd>{view.official.net}</dd>
								</div>
								<div>
									<dt>Working hours</dt>
									<dd>{view.official.workingHours}</dd>
								</div>
								<div>
									<dt>Straight time</dt>
									<dd>{view.official.straightHours}</dd>
								</div>
								<div>
									<dt>Overtime</dt>
									<dd>{view.official.overtimeHours}</dd>
								</div>
								<div>
									<dt>Penalty</dt>
									<dd>{view.official.penaltyHours}</dd>
								</div>
								<div>
									<dt>Sunday premium</dt>
									<dd>{view.official.sundayHours}</dd>
								</div>
								<div>
									<dt>Night differential</dt>
									<dd>{view.official.nightHours}</dd>
								</div>
								<div>
									<dt>FLSA</dt>
									<dd>{view.official.flsa}</dd>
								</div>
								<div>
									<dt>All-history annualized gross</dt>
									<dd>{view.official.annualized ?? 'Needs a week'}</dd>
								</div>
								<div>
									<dt>Last eight weeks, annualized</dt>
									<dd>{view.official.rolling ?? 'Needs eight weeks'}</dd>
								</div>
							</dl>
						</section>
					{/if}

					<dl class="stats">
						<div>
							<dt>Average weekly gross</dt>
							<dd>{view.weeklyAverage ?? 'Needs a finished week'}</dd>
						</div>
						<div>
							<dt>Average monthly gross</dt>
							<dd>{view.monthlyAverage ?? 'Needs a finished week'}</dd>
						</div>
						<div>
							<dt>Cumulative gross</dt>
							<dd>
								{view.cumulative ?? 'Needs a finished week'}
								<span class="meta"
									>Verified {view.verifiedGross}. Estimated {view.estimatedGross}.</span
								>
							</dd>
						</div>
						<div>
							<dt>Average weekly hours</dt>
							<dd>{view.weeklyHours ?? 'Needs a finished week'}</dd>
						</div>
						<div>
							<dt>Rolling eight-week annual</dt>
							<dd>
								{view.rollingAnnual ?? 'Not enough weeks'}
								<span class="meta">{view.rollingNote}</span>
							</dd>
						</div>
						<div>
							<dt>Calendar-year forecast</dt>
							<dd>
								{view.yearForecast ?? 'Needs a finished week'}
								<span class="meta"
									>Year to date plus the rest of the year. The open week is not added twice.</span
								>
							</dd>
						</div>
						<div>
							<dt>Finished weeks</dt>
							<dd>{view.completedWeeks}</dd>
						</div>
						<div>
							<dt>Change since previous week</dt>
							<dd>
								{#if view.change === null || view.direction === null}
									Needs two finished weeks
								{:else}
									<span class={view.direction}
										>{view.direction === 'up' ? 'Up' : view.direction === 'down' ? 'Down' : 'Flat'}
										{view.change}</span
									>
								{/if}
							</dd>
						</div>
					</dl>

					{#if view.currentWeek}
						<section class="panel" aria-labelledby="current-week">
							<h2 id="current-week">This service week</h2>
							<p class="span">{view.currentWeek.label}</p>
							<dl class="stats">
								<div>
									<dt>Accumulating gross</dt>
									<dd>{view.currentWeek.gross ?? 'Incomplete'}</dd>
								</div>
								<div>
									<dt>Known paid hours</dt>
									<dd>{view.currentWeek.hours ?? 'Incomplete'}</dd>
								</div>
							</dl>
							<p class="meta">{view.currentWeek.note}</p>
							{#if view.currentWeek.categories.length > 0}
								<ul class="categories">
									{#each view.currentWeek.categories as category (category.label)}
										<li>{category.label} {category.hours}</li>
									{/each}
								</ul>
							{/if}
						</section>
					{/if}

					{#if view.excludedNote}
						<p class="notice" role="status">{view.excludedNote}</p>
					{/if}
					{#if view.rateNote}
						<p class="notice" role="status">{view.rateNote}</p>
					{/if}

					<section class="panel" aria-labelledby="pay-settings">
						<h2 id="pay-settings">Pay settings</h2>
						<p class="span">{view.paySettings.intro}</p>
						{#if view.paySettings.rates.length === 0}
							<p class="meta">No rate row is on file.</p>
						{:else}
							{#each view.paySettings.rates as rate (rate.effective + rate.name)}
								<h3>{rate.name}</h3>
								<dl class="stats">
									<div>
										<dt>Effective date</dt>
										<dd>{rate.effective}</dd>
									</div>
									<div>
										<dt>Pay step</dt>
										<dd>{rate.payStep || 'Not recorded'}</dd>
									</div>
									<div>
										<dt>{rate.baseHourly ? 'PTF hourly rate' : 'Hourly rate'}</dt>
										<dd>{rate.hourly}</dd>
									</div>
									{#if rate.baseHourly}
										<div>
											<dt>Base hourly rate</dt>
											<dd>{rate.baseHourly}</dd>
										</div>
									{/if}
									<div>
										<dt>Night differential</dt>
										<dd>{rate.night}</dd>
									</div>
									{#if rate.annual}
										<div>
											<dt>Equivalent full-time annual</dt>
											<dd>{rate.annual}</dd>
										</div>
									{/if}
								</dl>
								{#if rate.baseline}
									<p class="meta">
										This effective date is the first recorded pay-period start, not a verified
										personnel-action date.
									</p>
								{/if}
								{#if rate.notes}
									<p class="meta">{rate.notes}</p>
								{/if}
							{/each}
						{/if}
						{#if view.paySettings.rule}
							<p class="meta">{view.paySettings.rule}</p>
						{/if}
						{#if data.canWriteRates}
							<form method="POST" action="?/addRate" class="rate-form" autocomplete="off">
								<h3>Add a rate</h3>
								<p class="meta">
									Adds one effective date. Older rows stay as they are. A day uses the latest row on
									or before that day.
								</p>
								<input type="hidden" name="csrf" value={data.csrf ?? ''} />
								<div class="rate-grid">
									<div class="field">
										<label for="rate-name">Name</label>
										<input id="rate-name" name="name" type="text" maxlength="80" required />
									</div>
									<div class="field">
										<label for="rate-effective">Effective date</label>
										<input id="rate-effective" name="effective" type="date" required />
									</div>
									<div class="field">
										<label for="rate-step">Pay step</label>
										<input
											id="rate-step"
											name="payStep"
											type="text"
											maxlength="2"
											autocapitalize="characters"
											required
										/>
									</div>
									<div class="field">
										<label for="rate-hourly">PTF hourly rate</label>
										<input
											id="rate-hourly"
											name="hourly"
											type="text"
											inputmode="decimal"
											autocomplete="off"
											required
										/>
									</div>
									<div class="field">
										<label for="rate-annual">Equivalent full-time annual</label>
										<input
											id="rate-annual"
											name="annual"
											type="text"
											inputmode="decimal"
											autocomplete="off"
											required
										/>
									</div>
									<div class="field">
										<label for="rate-night">Night differential</label>
										<input
											id="rate-night"
											name="night"
											type="text"
											inputmode="decimal"
											autocomplete="off"
											required
										/>
									</div>
								</div>
								<div class="field">
									<label for="rate-notes">Notes</label>
									<input
										id="rate-notes"
										name="notes"
										type="text"
										maxlength="400"
										autocomplete="off"
									/>
								</div>
								{#if form?.rateError}
									<p class="form-status-error" role="alert">{form.rateError}</p>
								{/if}
								<button type="submit">Add rate</button>
							</form>
						{:else}
							<p class="meta">
								New rates are written to the Carrier Pay Rates database. That database is not
								configured on this server, so this page cannot add one.
							</p>
						{/if}
					</section>

					<section class="panel" aria-labelledby="amazon-delivery">
						<h2 id="amazon-delivery">Amazon delivery</h2>
						<p class="span">{view.amazon.note}</p>
						<dl class="stats">
							<div>
								<dt>Assignments</dt>
								<dd>{view.amazon.assignments}</dd>
							</div>
							<div>
								<dt>Total hours</dt>
								<dd>{view.amazon.hours ?? 'Incomplete'}</dd>
							</div>
							<div>
								<dt>Average shift</dt>
								<dd>{view.amazon.average ?? 'Incomplete'}</dd>
							</div>
							<div>
								<dt>Estimated gross</dt>
								<dd>{view.amazon.gross ?? 'Incomplete'}</dd>
							</div>
						</dl>
					</section>

					<section class="panel" aria-labelledby="weekly-chart">
						<h2 id="weekly-chart">Weekly gross</h2>
						<p class="span">
							Bars are each finished week. The line is the cumulative weekly average.
						</p>
						{#if view.weeklyChart.length === 0}
							<p class="meta">No finished week to chart.</p>
						{:else}
							<div class="chart-scroll">
								<svg viewBox="0 0 {weeklyWidth} 148" role="img" aria-hidden="true" class="chart">
									{#each view.weeklyChart as point, index (point.id)}
										{@const height = bar(point.grossCents, weeklyPeak)}
										<rect
											x={index * 36 + 8}
											y={128 - height}
											width="20"
											{height}
											fill="var(--neon)"
										/>
										<text x={index * 36 + 18} y="144" text-anchor="middle">{point.label}</text>
									{/each}
									<polyline
										fill="none"
										stroke="var(--text)"
										stroke-width="1.5"
										points={view.weeklyChart
											.map(
												(point, index) =>
													`${index * 36 + 18},${lineY(point.averageCents, weeklyPeak)}`
											)
											.join(' ')}
									/>
								</svg>
							</div>
							<table>
								<caption
									>Finished weeks. Days without an entry are omitted, not stored as zero.</caption
								>
								<thead>
									<tr>
										<th scope="col">Week ending</th>
										<th scope="col">Gross</th>
										<th scope="col">Cumulative average</th>
									</tr>
								</thead>
								<tbody>
									{#each view.weeklyChart as point (point.id)}
										<tr>
											<td>{point.label}</td>
											<td>{point.gross}</td>
											<td>{point.average}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						{/if}
					</section>

					<section class="panel" aria-labelledby="annual-chart">
						<h2 id="annual-chart">Projected annual gross</h2>
						<p class="span">The projection after each finished week.</p>
						{#if view.annualChart.length === 0}
							<p class="meta">No finished week to chart.</p>
						{:else}
							<div class="chart-scroll">
								<svg viewBox="0 0 {annualWidth} 148" role="img" aria-hidden="true" class="chart">
									{#each view.annualChart as point, index (point.id)}
										{@const height = bar(point.cents, annualPeak)}
										<rect
											x={index * 36 + 8}
											y={128 - height}
											width="20"
											{height}
											fill="var(--neon)"
										/>
										<text x={index * 36 + 18} y="144" text-anchor="middle">{point.label}</text>
									{/each}
								</svg>
							</div>
							<table>
								<caption>Annual projection after each finished week.</caption>
								<thead>
									<tr>
										<th scope="col">Week ending</th>
										<th scope="col">Projected annual gross</th>
									</tr>
								</thead>
								<tbody>
									{#each view.annualChart as point (point.id)}
										<tr>
											<td>{point.label}</td>
											<td>{point.amount}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						{/if}
					</section>
				</section>
			{/if}
			{#if reportOpen && reportCatalog && weekly && data.reportPeriod}
				<div class="shift-report-host">
					<ShiftReportSheet
						catalog={reportCatalog}
						profile={workspace?.reportProfile ?? { displayName: '', position: '', station: '' }}
						activity={workspace?.activityLog ?? []}
						discrepancies={workspace?.discrepancies ?? []}
						csrf={data.csrf ?? ''}
						canWrite={data.canWriteCycle}
						weekStart={weekly.serviceWeekStart}
						weekEnd={weekly.serviceWeekEnd}
						period={data.reportPeriod}
						initialScope={reportKind}
						anchorDate={reportDate || weekly.serviceWeekStart}
						onclose={() => (reportOpen = false)}
					/>
				</div>
			{/if}
		{/if}
	{:else}
		<header class="intro">
			<p class="kicker">// λ SECURE ACCESS</p>
			<h1>Carrier payroll</h1>
			{#if data.gate === 'closed'}
				<p class="notice" role="status">Payroll access is not configured.</p>
			{:else}
				<p class="lede">Private. The passphrase stays on this form and out of the address bar.</p>
				<form method="POST" action="?/login" autocomplete="on">
					<div class="field">
						<label for="payroll-username">Username</label>
						<input
							id="payroll-username"
							name="username"
							type="text"
							autocomplete="username"
							value="payroll"
							spellcheck="false"
							autocapitalize="off"
						/>
					</div>
					<div class="field">
						<label for="payroll-passphrase">Passphrase</label>
						<input
							id="payroll-passphrase"
							name="password"
							type="password"
							autocomplete="current-password"
							required
							spellcheck="false"
							autocapitalize="off"
							autocorrect="off"
						/>
					</div>
					<input type="hidden" name="csrf" value={data.csrf ?? ''} />
					{#if form?.loginError}
						<p class="form-status-error" role="alert">{form.loginError}</p>
					{/if}
					<button type="submit">Enter</button>
				</form>
			{/if}
		</header>
	{/if}
</div>

<style>
	.payroll {
		max-inline-size: 64rem;
		min-inline-size: 0;
		margin-inline: auto;
		padding: var(--page-top-space, var(--space-3xl)) var(--space-md) var(--space-2xl);
	}

	.kicker,
	.meta,
	dt,
	.categories {
		font-family: var(--font-family-ocr);
	}

	.kicker {
		margin-bottom: 0.5rem;
		color: var(--neon);
		font-size: var(--font-size-sm);
		letter-spacing: var(--letter-spacing-wide);
	}

	h1,
	h2,
	h3,
	.total-value,
	dd {
		color: var(--text);
	}

	h1 {
		font-size: var(--font-size-3xl);
		line-height: var(--line-height-tight);
	}

	h2,
	h3 {
		font-size: var(--font-size-2xl);
		line-height: var(--line-height-tight);
	}

	h3 {
		margin-top: var(--space-lg);
		font-size: var(--font-size-xl);
	}

	.lede,
	.notice,
	.span,
	.estimate,
	.meta {
		color: var(--text-secondary);
		font-size: var(--font-size-sm);
		line-height: var(--line-height-body);
	}

	.lede,
	.span,
	.estimate {
		max-inline-size: 42rem;
		margin-top: var(--space-md);
	}

	.notice {
		margin-top: var(--space-lg);
		border: 1px solid color-mix(in oklab, var(--border) 30%, transparent);
		padding: 1.25rem;
	}

	.total {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.75rem;
		margin-top: var(--space-lg);
	}

	.total-value {
		font-family: var(--font-family-ibm);
		font-size: clamp(2.75rem, 12vw, 4.5rem);
		font-variant-numeric: tabular-nums;
		line-height: 0.95;
	}

	.total-unit {
		color: var(--text-secondary);
		font-size: var(--font-size-lg);
	}

	.stats {
		display: grid;
		gap: var(--space-md);
		margin-top: var(--space-xl);
	}

	@media (min-width: 40rem) {
		.stats {
			grid-template-columns: 1fr 1fr;
		}
	}

	dt {
		color: var(--text-meta);
		font-size: var(--font-size-xs);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	dd {
		margin-top: 0.35rem;
		font-family: var(--font-family-ibm);
		font-size: var(--font-size-xl);
		font-variant-numeric: tabular-nums;
		line-height: var(--line-height-snug);
	}

	.meta {
		display: block;
		margin-top: 0.35rem;
		font-size: var(--font-size-xs);
	}

	.panel {
		margin-top: var(--space-xl);
	}

	.up {
		color: var(--neon);
	}

	.down {
		color: var(--danger);
	}

	.categories {
		margin-top: var(--space-md);
		color: var(--text-secondary);
		font-size: var(--font-size-xs);
	}

	.categories li + li {
		margin-top: 0.35rem;
	}

	.chart-scroll {
		overflow-x: auto;
		margin-top: var(--space-md);
	}

	.chart {
		display: block;
		min-inline-size: 100%;
		block-size: auto;
	}

	text {
		fill: var(--text-meta);
		font-family: var(--font-family-ocr);
		font-size: 8px;
	}

	table {
		width: 100%;
		margin-top: var(--space-md);
		border-collapse: collapse;
		font-family: var(--font-family-ibm);
		font-size: var(--font-size-sm);
		font-variant-numeric: tabular-nums;
	}

	caption {
		margin-bottom: 0.5rem;
		color: var(--text-secondary);
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		text-align: left;
	}

	th,
	td {
		border-bottom: 1px solid color-mix(in oklab, var(--border) 30%, transparent);
		padding: 0.4rem 0.5rem 0.4rem 0;
		text-align: left;
	}

	form {
		margin-top: var(--space-lg);
	}

	.logout {
		margin-top: 0;
		margin-bottom: var(--space-md);
	}

	.field {
		/* Grid/flex min-size:auto otherwise locks to WebKit date intrinsic width. */
		min-inline-size: 0;
	}

	.field label {
		display: block;
		margin-bottom: 0.5rem;
		color: var(--text-label);
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.field + .field,
	.rate-grid {
		margin-top: var(--space-md);
	}

	.field input {
		box-sizing: border-box;
		display: block;
		inline-size: 100%;
		max-inline-size: 100%;
		min-inline-size: 0;
		border: 1px solid color-mix(in oklab, var(--border) 30%, transparent);
		border-radius: 0;
		background: var(--panel);
		padding: 0.5rem 0.75rem;
		color: var(--text);
		font-family: var(--font-family-ibm);
		font-size: var(--font-size-sm);
	}

	.field input[type='date'] {
		text-align: start;
	}

	.field input[type='date']::-webkit-date-and-time-value {
		/* Safari centers the value by default; match sibling text inputs. */
		text-align: start;
		margin-inline: 0;
	}

	.field input[type='date']::-webkit-datetime-edit {
		padding-block: 0;
		padding-inline: 0;
		min-inline-size: 0;
	}

	.field input:focus {
		border-color: var(--neon);
		outline: none;
	}

	.rate-grid {
		display: grid;
		gap: var(--space-md);
	}

	@media (min-width: 40rem) {
		.rate-grid {
			grid-template-columns: 1fr 1fr;
		}
	}

	button {
		margin-top: var(--space-md);
		border: 1px solid var(--neon);
		border-radius: 0;
		background: transparent;
		padding: 0.5rem 1rem;
		color: var(--text);
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.form-status-error {
		margin-top: var(--space-md);
		color: var(--danger);
		font-size: var(--font-size-sm);
	}

	.form-status-ok {
		margin-top: var(--space-md);
		color: var(--neon);
		font-size: var(--font-size-sm);
	}

	.view-tabs {
		display: flex;
		gap: 0.75rem;
		margin-top: var(--space-md);
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.view-tabs a {
		border-bottom: 1px solid transparent;
		padding-block-end: 0.15rem;
		color: var(--text-secondary);
		text-decoration: none;
	}

	.view-tabs a.active,
	.view-tabs a[aria-current='page'] {
		border-color: var(--neon);
		color: var(--neon);
	}

	.cal-grid {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: 1px;
		margin-top: var(--space-sm);
		border: 1px solid color-mix(in oklab, var(--border) 30%, transparent);
		background: color-mix(in oklab, var(--border) 30%, transparent);
	}

	.cal-dow,
	.cal-cell {
		background: var(--panel);
		padding: 0.25rem;
		min-block-size: 3.1rem;
		font-size: var(--font-size-xs);
		font-variant-numeric: tabular-nums;
	}

	.cal-dow {
		min-block-size: auto;
		text-align: center;
		font-family: var(--font-family-ocr);
		color: var(--text-label);
	}

	.cal-cell {
		display: grid;
		grid-template-rows: auto 1fr auto;
		color: inherit;
		text-decoration: none;
	}

	.cal-cell.out {
		opacity: 0.4;
	}

	.cal-cell.today {
		outline: 1px solid var(--neon);
		outline-offset: -1px;
	}

	.cal-cell.nsd {
		background: color-mix(in oklab, var(--panel) 70%, #334);
	}

	.cal-cell.selected {
		outline: 1px solid var(--text);
		outline-offset: -1px;
	}

	.cal-num {
		font-family: var(--font-family-ocr);
	}

	.cal-marks,
	.cal-assign {
		font-size: 0.6rem;
		color: var(--text-secondary);
	}

	.reminder-list {
		margin: 0.4rem 0 0;
		padding-inline-start: 1rem;
		font-size: var(--font-size-xs);
		color: var(--text-secondary);
	}

	.inline-forms {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		margin-top: 0.45rem;
	}

	.inline-forms button {
		margin-top: 0;
		padding: 0.35rem 0.55rem;
	}

	.schedule-detail {
		margin-top: var(--space-sm);
	}

	.compact-dashboard {
		min-inline-size: 0;
		max-inline-size: 100%;
		margin-top: var(--space-md);
		border: 1px solid color-mix(in oklab, var(--border) 30%, transparent);
		padding: 0.65rem;
		overflow-x: auto;
	}

	.timecard-surface {
		background: color-mix(in oklab, var(--panel) 92%, #000 8%);
		box-shadow: 0 0 0 1px color-mix(in oklab, var(--canvas) 55%, transparent);
		isolation: isolate;
	}

	.compact-head {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.5rem;
		align-items: flex-start;
	}

	.compact-head h1 {
		font-size: var(--font-size-lg);
	}

	.timecard-heading {
		min-inline-size: 0;
		flex: 1 1 12rem;
	}

	.report-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 0.75rem;
	}

	.report-actions button {
		margin-top: 0;
	}

	.week-nav {
		display: flex;
		gap: 0.55rem;
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
	}

	.timecard-week-nav {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0;
		width: 100%;
		margin-top: var(--space-sm);
		border: 1px solid color-mix(in oklab, var(--border) 55%, transparent);
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.timecard-week-nav__btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		min-block-size: var(--touch-target-comfortable);
		padding: 0.55rem 0.4rem;
		border-inline-end: 1px solid color-mix(in oklab, var(--border) 45%, transparent);
		color: var(--text-secondary);
		text-decoration: none;
		text-align: center;
		background: color-mix(in oklab, var(--chrome) 70%, transparent);
		transition:
			color var(--duration) var(--ease),
			background var(--duration) var(--ease),
			border-color var(--duration) var(--ease);
	}

	.timecard-week-nav__btn:last-child {
		border-inline-end: 0;
	}

	.timecard-week-nav__btn:hover {
		color: var(--text);
		background: color-mix(in oklab, var(--panel) 80%, var(--neon) 8%);
	}

	.timecard-week-nav__btn:active {
		background: color-mix(in oklab, var(--neon) 18%, var(--panel));
		color: var(--text);
	}

	.timecard-week-nav__btn:focus-visible {
		outline: 2px solid var(--neon);
		outline-offset: -2px;
		z-index: 1;
	}

	.timecard-week-nav__btn.is-current {
		color: var(--neon);
		background: color-mix(in oklab, var(--neon) 14%, var(--panel));
		box-shadow: inset 0 -2px 0 var(--neon);
	}

	.timecard-week-nav__chev {
		font-size: 1.1rem;
		line-height: 1;
		color: inherit;
	}

	.compact-stats {
		margin-top: var(--space-sm);
		gap: var(--space-sm);
	}

	.timecard-hero-stats {
		gap: 0.65rem 0.85rem;
	}

	.timecard-hero-stats > div:nth-child(-n + 2) dd {
		font-size: clamp(1.35rem, 5.5vw, 1.85rem);
		color: var(--text);
	}

	.compact-stats dd {
		font-size: var(--font-size-lg);
	}

	.threshold {
		margin-top: var(--space-sm);
	}

	.threshold-zone {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.35rem 0.75rem;
		margin-bottom: 1.15rem;
		font-family: var(--font-family-ocr);
		font-size: 0.65rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.threshold-zone__label {
		color: var(--text-secondary);
	}

	.threshold-zone[data-zone='straight'] .threshold-zone__label {
		color: var(--pay-straight);
	}

	.threshold-zone[data-zone='overtime'] .threshold-zone__label {
		color: var(--pay-overtime);
	}

	.threshold-zone[data-zone='penalty'] .threshold-zone__label {
		color: var(--pay-penalty);
	}

	.threshold-zone[data-zone='over-60'] .threshold-zone__label,
	.threshold-zone__overflow {
		color: var(--pay-threshold-60);
	}

	.threshold-bar {
		position: relative;
		display: flex;
		width: 100%;
		height: 0.95rem;
		border: 1px solid color-mix(in oklab, var(--border) 40%, transparent);
		overflow: visible;
		background: color-mix(in oklab, var(--chrome) 55%, transparent);
	}

	.threshold-bar.is-over-scale {
		box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--pay-threshold-60) 55%, transparent);
	}

	.threshold-seg {
		position: relative;
		display: block;
		flex: 1 1 auto;
		min-width: 0;
		height: 100%;
		border-inline-end: 1px solid color-mix(in oklab, var(--canvas) 55%, transparent);
	}

	.threshold-seg:last-of-type {
		border-inline-end: 0;
	}

	.threshold-seg--straight {
		background: var(--pay-straight-muted);
	}

	.threshold-seg--overtime {
		background: var(--pay-overtime-muted);
	}

	.threshold-seg--penalty {
		background: var(--pay-penalty-muted);
	}

	.threshold-seg__fill {
		display: block;
		height: 100%;
		max-width: 100%;
	}

	.threshold-seg--straight .threshold-seg__fill {
		background: var(--pay-straight);
	}

	.threshold-seg--overtime .threshold-seg__fill {
		background: var(--pay-overtime);
	}

	.threshold-seg--penalty .threshold-seg__fill {
		background: var(--pay-penalty);
	}

	.threshold-needle {
		position: absolute;
		top: -0.2rem;
		bottom: -0.2rem;
		width: 2px;
		margin-left: -1px;
		background: var(--text);
		box-shadow: 0 0 0 1px color-mix(in oklab, var(--canvas) 70%, transparent);
		pointer-events: none;
		z-index: 2;
	}

	.threshold-bar.is-over-scale .threshold-needle {
		background: var(--pay-threshold-60);
	}

	.mark {
		position: absolute;
		top: -1.05rem;
		font-family: var(--font-family-ocr);
		font-size: 0.6rem;
		color: var(--text-muted);
		transform: translateX(-50%);
		white-space: nowrap;
		pointer-events: none;
	}

	.mark-40 {
		left: calc((40 / 60) * 100%);
	}

	.mark-56 {
		left: calc((56 / 60) * 100%);
	}

	.mark-60 {
		left: 100%;
		transform: translateX(-100%);
		color: var(--pay-threshold-60);
	}

	.threshold-meta {
		margin-top: 0.45rem;
	}

	.pay-breakdown {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.4rem;
		margin-top: var(--space-sm);
	}

	.pay-metric {
		display: grid;
		grid-template-columns: auto 1fr;
		grid-template-rows: auto auto;
		column-gap: 0.35rem;
		row-gap: 0.1rem;
		align-items: center;
		min-width: 0;
		padding: 0.45rem 0.4rem;
		border: 1px solid color-mix(in oklab, var(--border) 32%, transparent);
		background: color-mix(in oklab, var(--chrome) 55%, transparent);
	}

	.pay-metric__swatch {
		grid-row: 1 / span 2;
		inline-size: 0.45rem;
		block-size: 100%;
		min-block-size: 1.6rem;
		background: currentColor;
	}

	.pay-metric__label {
		font-family: var(--font-family-ocr);
		font-size: 0.58rem;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-secondary);
		line-height: 1.2;
	}

	.pay-metric__hours {
		font-family: var(--font-family-ibm);
		font-size: var(--font-size-sm);
		font-variant-numeric: tabular-nums;
		line-height: 1.1;
		color: inherit;
	}

	.pay-metric--straight {
		color: var(--pay-straight);
		border-color: color-mix(in oklab, var(--pay-straight) 45%, transparent);
	}

	.pay-metric--overtime {
		color: var(--pay-overtime);
		border-color: color-mix(in oklab, var(--pay-overtime) 45%, transparent);
	}

	.pay-metric--penalty {
		color: var(--pay-penalty);
		border-color: color-mix(in oklab, var(--pay-penalty) 45%, transparent);
	}

	.pay-extras {
		display: flex;
		flex-wrap: wrap;
		gap: 0.45rem 0.75rem;
		margin-top: 0.45rem;
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		color: var(--text-secondary);
	}

	.table-scroll {
		max-inline-size: 100%;
		overflow-x: auto;
	}

	.week-table {
		inline-size: 100%;
		max-inline-size: 100%;
		margin-top: var(--space-sm);
		font-size: var(--font-size-xs);
		font-variant-numeric: tabular-nums;
	}

	.day-pay-chips {
		display: inline-flex;
		align-items: center;
		gap: 0.18rem;
		margin-inline-start: 0.35rem;
		vertical-align: middle;
	}

	.day-name {
		min-inline-size: max-content;
	}

	.day-num {
		white-space: nowrap;
		min-inline-size: 5ch;
	}

	@media (min-width: 40rem) {
		.day-break {
			display: none;
		}
	}

	@media (max-width: 39.99rem) {
		.week-table .day-col,
		.week-table .day-cell {
			width: max-content;
			min-inline-size: 5ch;
		}

		.week-table .day-cell {
			display: flex;
			flex-direction: column;
			align-items: flex-start;
			justify-content: center;
			gap: 0.12rem;
			line-height: var(--line-height-tight);
			padding-block: 0.22rem;
		}

		.week-table .day-summary td {
			padding-block: 0.22rem;
			vertical-align: middle;
		}

		.week-table .day-toggle {
			line-height: var(--line-height-tight);
		}

		.week-table .day-pay-chips {
			display: flex;
			width: max-content;
			margin: 0;
		}
	}

	.day-pay-chip {
		display: inline-block;
		inline-size: 0.45rem;
		block-size: 0.45rem;
		border: 1px solid color-mix(in oklab, var(--text) 25%, transparent);
	}

	.day-pay-chip--straight {
		background: var(--pay-straight);
	}

	.day-pay-chip--overtime {
		background: var(--pay-overtime);
	}

	.day-pay-chip--penalty {
		background: var(--pay-penalty);
	}

	.day-pay-chip--extended {
		background: var(--pay-threshold-60);
	}

	.partial-note {
		margin: 0.35rem 0 0;
		color: var(--danger, #f0a000);
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
	}

	.day-summary {
		cursor: pointer;
	}

	.day-summary td {
		transition: background-color var(--duration) var(--ease);
	}

	.day-toggle {
		margin: 0;
		border: 0;
		padding: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		letter-spacing: inherit;
		text-transform: none;
		cursor: pointer;
		text-align: start;
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
	}

	.day-toggle:focus-visible {
		color: var(--neon);
	}

	@media (hover: hover) and (pointer: fine) {
		.day-summary:hover td {
			background: color-mix(in oklab, var(--neon) 8%, transparent);
		}

		.day-summary:hover .day-toggle {
			color: var(--neon);
		}
	}

	.day-summary:focus-within td {
		background: color-mix(in oklab, var(--neon) 6%, transparent);
	}

	.day-summary.is-open td {
		background: color-mix(in oklab, var(--neon) 12%, var(--panel));
	}

	.day-summary.is-open .day-cell {
		box-shadow: inset 2px 0 0 var(--neon);
	}

	@media (hover: hover) and (pointer: fine) {
		.day-summary:active td {
			background: color-mix(in oklab, var(--neon) 16%, var(--panel));
		}
	}

	@media (hover: none), (pointer: coarse) {
		.day-summary:active td {
			background: color-mix(in oklab, var(--neon) 18%, var(--panel));
		}
	}

	.warn-chip {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-inline-size: 0.95rem;
		block-size: 0.95rem;
		border: 1px solid var(--danger, #f0a000);
		color: var(--danger, #f0a000);
		font-family: var(--font-family-ocr);
		font-size: 0.65rem;
		line-height: 1;
	}

	.note-flag {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--neon, #39ff14);
		font-size: 0.7rem;
		line-height: 1;
	}

	.private-notes {
		margin-top: 0.55rem;
		border-top: 1px solid color-mix(in oklab, var(--border) 28%, transparent);
		padding-top: 0.45rem;
	}

	.private-notes-heading {
		margin: 0;
		font-family: var(--font-family-ocr);
		font-size: 0.65rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--text-label);
	}

	.private-note-form {
		display: grid;
		gap: 0.35rem;
		margin-top: 0.4rem;
	}

	.private-note-label {
		font-family: var(--font-family-ocr);
		font-size: 0.6rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--text-label);
	}

	.private-note-form textarea {
		width: 100%;
		resize: vertical;
		min-block-size: 3.5rem;
		border: 1px solid color-mix(in oklab, var(--border) 40%, transparent);
		background: color-mix(in oklab, var(--panel) 70%, transparent);
		color: inherit;
		font: inherit;
		padding: 0.35rem;
	}

	.private-note-form button {
		justify-self: start;
	}

	.private-note-text {
		margin: 0.25rem 0 0;
		padding: 0.35rem;
		white-space: pre-wrap;
		word-break: break-word;
		border: 1px solid color-mix(in oklab, var(--border) 28%, transparent);
		font: inherit;
		font-size: var(--font-size-xs);
	}

	.day-detail-row td {
		padding: 0.35rem 0.25rem 0.55rem;
		border-top: 0;
	}

	.day-detail {
		border: 1px solid color-mix(in oklab, var(--border) 28%, transparent);
		padding: 0.5rem;
		background: color-mix(in oklab, var(--panel) 80%, transparent);
	}

	.day-warn {
		margin: 0 0 0.45rem;
		color: var(--danger, #f0a000);
		font-size: var(--font-size-xs);
	}

	.day-facts {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.35rem 0.75rem;
		margin: 0;
	}

	@media (min-width: 40rem) {
		.day-facts {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}

	.day-facts dt {
		margin: 0;
		color: var(--text-label);
		font-family: var(--font-family-ocr);
		font-size: 0.6rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.day-facts dd {
		margin: 0;
		font-variant-numeric: tabular-nums;
	}

	.day-timeline {
		margin-top: 0.55rem;
	}

	.day-timeline-track {
		position: relative;
		display: flex;
		height: 0.85rem;
		border: 1px solid color-mix(in oklab, var(--border) 30%, transparent);
		overflow: hidden;
	}

	.seg {
		display: block;
		height: 100%;
		min-width: 2px;
	}

	.seg-straight {
		background: var(--pay-straight);
	}

	.seg-overtime {
		background: var(--pay-overtime);
	}

	.seg-penalty {
		background: var(--pay-penalty);
	}

	.seg-extended {
		background: var(--pay-threshold-60);
	}

	.day-mark {
		position: absolute;
		top: -0.95rem;
		font-family: var(--font-family-ocr);
		font-size: 0.55rem;
		color: var(--text-secondary);
		transform: translateX(-50%);
	}

	.mark-8 {
		left: calc((8 / 12) * 100%);
	}

	.mark-10 {
		left: calc((10 / 12) * 100%);
	}

	.mark-12 {
		left: 100%;
	}

	.timeline-legend {
		display: flex;
		flex-wrap: wrap;
		gap: 0.55rem;
		margin: 0.35rem 0 0;
		padding: 0;
		list-style: none;
		font-family: var(--font-family-ocr);
		font-size: 0.6rem;
		color: var(--text-secondary);
	}

	.swatch {
		display: inline-block;
		inline-size: 0.55rem;
		block-size: 0.55rem;
		margin-inline-end: 0.2rem;
		vertical-align: middle;
	}

	.premium-row {
		margin: 0.4rem 0 0;
		font-size: var(--font-size-xs);
		color: var(--text-secondary);
	}

	.pay-lines {
		width: 100%;
		margin-top: 0.45rem;
		font-size: var(--font-size-xs);
		font-variant-numeric: tabular-nums;
	}

	.pay-lines th,
	.pay-lines td {
		padding: 0.2rem 0.3rem;
		text-align: start;
		border-bottom: 1px solid color-mix(in oklab, var(--border) 20%, transparent);
	}

	@media (max-width: 24.99rem) {
		.pay-breakdown {
			gap: 0.3rem;
		}

		.pay-metric {
			padding: 0.4rem 0.3rem;
		}

		.pay-metric__label {
			font-size: 0.52rem;
		}

		.pay-metric__hours {
			font-size: var(--font-size-xs);
		}

		.mark-56 {
			letter-spacing: -0.02em;
		}

		.timecard-week-nav__btn {
			padding-inline: 0.25rem;
			font-size: 0.7rem;
		}
	}

	@media (max-width: 22.5rem) {
		.week-table th,
		.week-table td {
			padding-inline-end: 0.15rem;
		}
	}

	@media (min-width: 40rem) {
		.timecard-hero-stats {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		border: 0;
	}

	.print-only {
		display: none;
	}

	.entry-panel {
		border: 1px solid color-mix(in oklab, var(--border) 30%, transparent);
		padding: 0.65rem;
	}

	.entry-form {
		margin-top: 0;
	}

	.entry-form h2 {
		font-size: var(--font-size-lg);
	}

	.entry-grid {
		display: grid;
		gap: var(--space-sm);
		margin-top: var(--space-sm);
		min-inline-size: 0;
	}

	.entry-grid .field + .field {
		margin-top: 0;
	}

	@media (min-width: 40rem) {
		.entry-grid {
			grid-template-columns: repeat(3, 1fr);
		}

		.entry-grid.journal-fields,
		.lunch-details.entry-grid {
			grid-template-columns: repeat(2, 1fr);
		}
	}

	.field-journal-edit {
		margin-top: var(--space-sm);
		border-inline-start: 2px solid var(--neon);
		padding-inline-start: 0.75rem;
	}

	.field-journal-form {
		margin-top: var(--space-sm);
	}

	.check {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin-top: var(--space-sm);
		color: var(--text-label);
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.check input {
		inline-size: 1rem;
		block-size: 1rem;
		margin: 0;
		border-radius: 0;
		accent-color: var(--neon);
	}

	.cross-craft-flag {
		min-block-size: var(--touch-target);
		min-inline-size: 0;
		flex-wrap: wrap;
	}

	.cross-craft-summary,
	.cross-craft-panel,
	.cross-craft-scope,
	.cross-craft-more {
		min-inline-size: 0;
	}

	.cross-craft-summary {
		margin-top: var(--space-sm);
	}

	.cross-craft-summary dl,
	.cross-craft-panel {
		margin-top: var(--space-sm);
	}

	.cross-craft-summary dl {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
		gap: var(--space-sm);
		margin-bottom: 0;
	}

	.cross-craft-summary dd,
	.cross-craft-lines,
	.cross-craft-lines p {
		overflow-wrap: anywhere;
	}

	.cross-craft-lines {
		margin: var(--space-sm) 0 0;
		padding: 0;
		list-style: none;
	}

	.cross-craft-lines li + li {
		margin-top: var(--space-sm);
	}

	.cross-craft-panel {
		border-inline-start: 2px solid var(--neon);
		padding-inline-start: 0.75rem;
	}

	.cross-craft-scope {
		margin-top: var(--space-sm);
		border: 0;
		padding: 0;
	}

	.cross-craft-scope legend,
	.cross-craft-more summary {
		color: var(--text-label);
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.cross-craft-choice {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-block-size: var(--touch-target);
		min-inline-size: 0;
		color: var(--text-label);
		font-family: var(--font-family-ocr);
		font-size: var(--font-size-xs);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.cross-craft-choice input {
		inline-size: 1rem;
		block-size: 1rem;
		margin: 0;
		accent-color: var(--neon);
	}

	.cross-craft-hours {
		display: none;
	}

	.cross-craft-scope:has(input[value='partial']:checked) .cross-craft-hours {
		display: block;
	}

	.cross-craft-more summary {
		display: flex;
		align-items: center;
		min-block-size: var(--touch-target);
		cursor: pointer;
	}

	.field select {
		box-sizing: border-box;
		display: block;
		inline-size: 100%;
		max-inline-size: 100%;
		min-inline-size: 0;
		border: 1px solid color-mix(in oklab, var(--border) 30%, transparent);
		border-radius: 0;
		background: var(--panel);
		padding: 0.5rem 0.75rem;
		color: var(--text);
		font-family: var(--font-family-ibm);
		font-size: var(--font-size-sm);
	}

	.lunch-details {
		border-inline-start: 2px solid var(--neon);
		padding-inline-start: 0.75rem;
	}

	.lunch-none {
		margin-top: var(--space-sm);
		border-inline-start: 2px solid color-mix(in oklab, var(--border) 50%, transparent);
		padding-inline-start: 0.75rem;
	}

	@media print {
		.intro,
		.no-print,
		.logout,
		button {
			display: none !important;
		}
		.payroll.report-open .intro,
		.payroll.report-open .panel,
		.payroll.report-open .print-only,
		.payroll.report-open .notice,
		.payroll.report-open .form-status-ok {
			display: none !important;
		}
		.shift-report-host {
			display: block !important;
		}
		.print-only {
			display: block;
			margin-top: var(--space-sm);
			font-family: var(--font-family-ocr);
			font-size: var(--font-size-xs);
		}
		.payroll {
			max-inline-size: 100%;
			padding: 0;
		}
		.compact-dashboard {
			margin-top: 0;
			border: 0;
			padding: 0;
		}
	}
</style>
