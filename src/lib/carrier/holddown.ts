/**
 * PTF/CCA hold-down (opt / lockdown) tracking.
 * Independent of schedule, clock rings, payroll, and leave.
 */
import { addCalendarDays } from './calendar';

export type HoldDownTerminology = 'lockdown' | 'hold-down' | 'opt';

export type HoldDownStatus =
	| 'pending'
	| 'awarded'
	| 'not-awarded'
	| 'withdrawn'
	| 'ended';

export type HoldDownRequest = {
	id: string;
	/** Personal assignment label (route / string / desk name). */
	label: string;
	submittedOn: string;
	requestedStart: string;
	expectedEnd: string | null;
	confirmedStart: string | null;
	confirmedEnd: string | null;
	status: HoldDownStatus;
	notes: string | null;
};

export type AssignmentDayStatus = 'FREE AGENT' | 'PENDING' | 'LOCKED DOWN';

export type AssignmentDayView = {
	date: string;
	status: AssignmentDayStatus;
	/** Confirmed active assignment on this date, if any. */
	active: HoldDownRequest | null;
	/** Pending requests that apply to this date (may coexist with active). */
	pending: HoldDownRequest[];
	/** Confirmed assignments that overlap this date (conflicts when > 1). */
	conflicts: HoldDownRequest[];
};

export type HoldDownReminderKind =
	| 'pending-approaching'
	| 'pending-start-unconfirmed'
	| 'upcoming-confirmed'
	| 'expected-ending'
	| 'needs-end-confirmation';

export type HoldDownReminder = {
	kind: HoldDownReminderKind;
	requestId: string;
	label: string;
	date: string;
	message: string;
};

function inInclusiveRange(date: string, start: string, end: string | null): boolean {
	if (date < start) return false;
	if (end === null) return true;
	return date <= end;
}

/** A submitted slip is pending; awarding is always an explicit status change. */
export function isPendingOn(request: HoldDownRequest, date: string): boolean {
	if (request.status !== 'pending') return false;
	return inInclusiveRange(date, request.requestedStart, request.expectedEnd);
}

/**
 * Confirmed assignment coverage. Expected end never auto-terminates —
 * only confirmedEnd or status `ended` closes the range.
 */
export function isActiveOn(request: HoldDownRequest, date: string): boolean {
	if (request.status !== 'awarded' && request.status !== 'ended') return false;
	const start = request.confirmedStart;
	if (!start) return false;
	if (request.status === 'ended') {
		const end = request.confirmedEnd;
		if (!end) return false;
		return inInclusiveRange(date, start, end);
	}
	return inInclusiveRange(date, start, request.confirmedEnd);
}

export function deriveAssignmentStatus(
	date: string,
	requests: readonly HoldDownRequest[]
): AssignmentDayView {
	const activeList = requests.filter((request) => isActiveOn(request, date));
	const pending = requests.filter((request) => isPendingOn(request, date));
	const conflicts = activeList.length > 1 ? activeList : [];
	const active = activeList[0] ?? null;
	let status: AssignmentDayStatus = 'FREE AGENT';
	if (active) status = 'LOCKED DOWN';
	else if (pending.length > 0) status = 'PENDING';
	return { date, status, active, pending, conflicts };
}

export function awardHoldDown(
	request: HoldDownRequest,
	confirmedStart: string,
	confirmedEnd: string | null = null
): HoldDownRequest {
	return {
		...request,
		status: 'awarded',
		confirmedStart,
		confirmedEnd
	};
}

export function endHoldDown(request: HoldDownRequest, confirmedEnd: string): HoldDownRequest {
	return {
		...request,
		status: 'ended',
		confirmedEnd
	};
}

export function extendHoldDown(
	request: HoldDownRequest,
	confirmedEnd: string | null
): HoldDownRequest {
	if (request.status !== 'awarded' && request.status !== 'ended') return request;
	return {
		...request,
		status: 'awarded',
		confirmedEnd
	};
}

export function markNotAwarded(request: HoldDownRequest): HoldDownRequest {
	return { ...request, status: 'not-awarded' };
}

export function withdrawHoldDown(request: HoldDownRequest): HoldDownRequest {
	return { ...request, status: 'withdrawn' };
}

/**
 * Date-derived reminders for the in-app surface. No push or background jobs.
 */
export function holdDownReminders(
	today: string,
	requests: readonly HoldDownRequest[],
	options: { approachingDays?: number; upcomingDays?: number } = {}
): HoldDownReminder[] {
	const approachingDays = options.approachingDays ?? 7;
	const upcomingDays = options.upcomingDays ?? 14;
	const reminders: HoldDownReminder[] = [];
	const horizon = addCalendarDays(today, Math.max(approachingDays, upcomingDays));

	for (const request of requests) {
		if (request.status === 'pending') {
			const start = request.requestedStart;
			const daysUntil = Math.round(
				(Date.parse(`${start}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000
			);
			if (daysUntil >= 0 && daysUntil <= approachingDays) {
				reminders.push({
					kind: 'pending-approaching',
					requestId: request.id,
					label: request.label,
					date: start,
					message: `Pending ${request.label} starts ${start}.`
				});
			}
			if (daysUntil <= 0 && !request.confirmedStart) {
				reminders.push({
					kind: 'pending-start-unconfirmed',
					requestId: request.id,
					label: request.label,
					date: start,
					message: `${request.label} reached its requested start without confirmation.`
				});
			}
		}

		if (request.status === 'awarded' && request.confirmedStart) {
			const start = request.confirmedStart;
			if (start > today && start <= horizon) {
				reminders.push({
					kind: 'upcoming-confirmed',
					requestId: request.id,
					label: request.label,
					date: start,
					message: `Confirmed ${request.label} begins ${start}.`
				});
			}
			if (request.expectedEnd && request.expectedEnd >= today && request.expectedEnd <= horizon) {
				reminders.push({
					kind: 'expected-ending',
					requestId: request.id,
					label: request.label,
					date: request.expectedEnd,
					message: `${request.label} expected end is ${request.expectedEnd}.`
				});
			}
			if (
				request.expectedEnd &&
				request.expectedEnd < today &&
				request.confirmedEnd === null
			) {
				reminders.push({
					kind: 'needs-end-confirmation',
					requestId: request.id,
					label: request.label,
					date: request.expectedEnd,
					message: `${request.label} passed its expected end and needs an extension or end confirmation.`
				});
			}
		}
	}

	return reminders.sort((left, right) => left.date.localeCompare(right.date));
}

export function terminologyLabel(
	status: AssignmentDayStatus,
	term: HoldDownTerminology = 'lockdown'
): string {
	if (status === 'FREE AGENT') return 'FREE AGENT';
	if (status === 'PENDING') return 'PENDING';
	if (term === 'hold-down') return 'HOLD-DOWN';
	if (term === 'opt') return 'OPTED';
	return 'LOCKED DOWN';
}

export function createHoldDownRequest(input: {
	id: string;
	label: string;
	submittedOn: string;
	requestedStart: string;
	expectedEnd?: string | null;
	notes?: string | null;
}): HoldDownRequest {
	return {
		id: input.id,
		label: input.label,
		submittedOn: input.submittedOn,
		requestedStart: input.requestedStart,
		expectedEnd: input.expectedEnd ?? null,
		confirmedStart: null,
		confirmedEnd: null,
		status: 'pending',
		notes: input.notes ?? null
	};
}
