import {
	awardHoldDown,
	createHoldDownRequest,
	endHoldDown,
	extendHoldDown,
	markNotAwarded,
	withdrawHoldDown,
	type HoldDownTerminology
} from '$lib/carrier/holddown';
import {
	defaultVariableSchedule,
	upsertAttendance,
	upsertOverride,
	type AttendanceStatus,
	type ScheduleConfig,
	type ScheduleMode
} from '$lib/carrier/schedule';
import type { CarrierCycleState } from '$lib/carrier/state';

function calendarDay(value: string): string | null {
	const day = value.trim();
	if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
	return day;
}

export function applyScheduleMode(
	state: CarrierCycleState,
	mode: ScheduleMode,
	fields: {
		weeklyDaysOff?: string;
		anchorNsd?: string;
		direction?: string;
	}
): CarrierCycleState | { error: string } {
	const overrides = state.schedule.overrides;
	if (mode === 'variable') {
		return { ...state, schedule: { mode: 'variable', overrides } };
	}
	if (mode === 'fixed') {
		const days = (fields.weeklyDaysOff ?? '')
			.split(',')
			.map((part) => Number(part.trim()))
			.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
		return { ...state, schedule: { mode: 'fixed', weeklyDaysOff: days, overrides } };
	}
	const anchor = calendarDay(fields.anchorNsd ?? '');
	if (!anchor) return { error: 'Rotating schedule needs a known non-scheduled date.' };
	const direction = fields.direction === 'backward' ? 'backward' : 'forward';
	return {
		...state,
		schedule: { mode: 'rotating', anchorNsd: anchor, direction, overrides }
	};
}

export function applyScheduleDay(
	state: CarrierCycleState,
	fields: { date: string; scheduled: string }
): CarrierCycleState | { error: string } {
	const date = calendarDay(fields.date);
	if (!date) return { error: 'Date needs a real calendar day.' };
	if (fields.scheduled !== 'scheduled-work' && fields.scheduled !== 'scheduled-off') {
		return { error: 'Scheduled status must be work or off.' };
	}
	return {
		...state,
		schedule: upsertOverride(state.schedule, {
			date,
			scheduled: fields.scheduled
		})
	};
}

export function applyAttendanceDay(
	state: CarrierCycleState,
	fields: { date: string; attendance: string }
): CarrierCycleState | { error: string } {
	const date = calendarDay(fields.date);
	if (!date) return { error: 'Date needs a real calendar day.' };
	const allowed: AttendanceStatus[] = [
		'worked',
		'confirmed-off',
		'annual-leave',
		'sick-leave',
		'other-leave',
		'unknown'
	];
	if (!allowed.includes(fields.attendance as AttendanceStatus)) {
		return { error: 'Attendance status is not recognized.' };
	}
	if (fields.attendance === 'unknown') {
		return {
			...state,
			attendance: state.attendance.filter((row) => row.date !== date)
		};
	}
	return {
		...state,
		attendance: upsertAttendance(state.attendance, {
			date,
			attendance: fields.attendance as Exclude<AttendanceStatus, 'unknown'>
		})
	};
}

export function applyHoldDownCreate(
	state: CarrierCycleState,
	fields: {
		id: string;
		label: string;
		submittedOn: string;
		requestedStart: string;
		expectedEnd: string;
		notes: string;
	}
): CarrierCycleState | { error: string } {
	const label = fields.label.trim();
	if (!label || label.length > 80) return { error: 'Assignment label needs 1–80 characters.' };
	const submittedOn = calendarDay(fields.submittedOn);
	const requestedStart = calendarDay(fields.requestedStart);
	if (!submittedOn || !requestedStart) return { error: 'Hold-down dates need real calendar days.' };
	const expectedEnd = fields.expectedEnd.trim() ? calendarDay(fields.expectedEnd) : null;
	if (fields.expectedEnd.trim() && !expectedEnd) {
		return { error: 'Expected end needs a real calendar day.' };
	}
	const id = fields.id.trim() || `hd-${Date.now().toString(36)}`;
	const request = createHoldDownRequest({
		id,
		label,
		submittedOn,
		requestedStart,
		expectedEnd,
		notes: fields.notes.trim() || null
	});
	return { ...state, holdDowns: [...state.holdDowns, request] };
}

export function applyHoldDownStatus(
	state: CarrierCycleState,
	fields: {
		id: string;
		action: string;
		confirmedStart: string;
		confirmedEnd: string;
	}
): CarrierCycleState | { error: string } {
	const index = state.holdDowns.findIndex((row) => row.id === fields.id);
	if (index < 0) return { error: 'That hold-down request was not found.' };
	const current = state.holdDowns[index];
	let next: typeof current;
	if (fields.action === 'award') {
		const start = calendarDay(fields.confirmedStart) ?? current.requestedStart;
		const end = fields.confirmedEnd.trim() ? calendarDay(fields.confirmedEnd) : null;
		if (fields.confirmedEnd.trim() && !end) return { error: 'Confirmed end needs a real day.' };
		next = awardHoldDown(current, start, end);
	} else if (fields.action === 'end') {
		const end = calendarDay(fields.confirmedEnd);
		if (!end) return { error: 'Ending an assignment needs a confirmed end date.' };
		next = endHoldDown(current, end);
	} else if (fields.action === 'extend') {
		const end = fields.confirmedEnd.trim() ? calendarDay(fields.confirmedEnd) : null;
		if (fields.confirmedEnd.trim() && !end) return { error: 'Extension end needs a real day.' };
		next = extendHoldDown(current, end);
	} else if (fields.action === 'not-awarded') {
		next = markNotAwarded(current);
	} else if (fields.action === 'withdraw') {
		next = withdrawHoldDown(current);
	} else {
		return { error: 'Unknown hold-down action.' };
	}
	const holdDowns = [...state.holdDowns];
	holdDowns[index] = next;
	return { ...state, holdDowns };
}

export function applyTerminology(
	state: CarrierCycleState,
	term: string
): CarrierCycleState | { error: string } {
	if (term !== 'lockdown' && term !== 'hold-down' && term !== 'opt') {
		return { error: 'Terminology must be lockdown, hold-down, or opt.' };
	}
	return { ...state, terminology: term as HoldDownTerminology };
}

export function resetToVariable(state: CarrierCycleState): CarrierCycleState {
	return { ...state, schedule: defaultVariableSchedule() };
}

export type { ScheduleConfig };
