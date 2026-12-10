/**
 * Writes for employee shift notes and discrepancies.
 * Stored on CarrierCycle state. Does not change clock rings or pay.
 */
import {
	activityCategory,
	combineEventAt,
	discrepancyStatus,
	isCalendarDay,
	parseReportHours,
	parseReportProfile,
	type ActivityEntry,
	type TimekeepingDiscrepancy
} from '$lib/payroll/documentation';
import type { CarrierCycleState } from './state';

const MAX_ACTIVITY = 200;
const MAX_DISCREPANCIES = 100;

function hasControl(value: string): boolean {
	for (let index = 0; index < value.length; index += 1) {
		const code = value.charCodeAt(index);
		if (code < 32 && code !== 9 && code !== 10 && code !== 13) return true;
	}
	return false;
}

function newId(prefix: string): string {
	return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function applyReportProfile(
	state: CarrierCycleState,
	fields: { displayName: string; position: string; station: string }
): CarrierCycleState | { error: string } {
	const profile = parseReportProfile(fields);
	if ('error' in profile) return profile;
	return { ...state, reportProfile: profile };
}

export function applyActivityEntry(
	state: CarrierCycleState,
	fields: {
		id: string;
		shiftDate: string;
		category: string;
		body: string;
		eventTime: string;
		includeInReport: boolean;
		supervisorName: string;
	},
	now: Date = new Date()
): CarrierCycleState | { error: string } {
	if (!isCalendarDay(fields.shiftDate))
		return { error: 'The shift date needs a real calendar day.' };
	const body = fields.body.trim();
	if (!body || body.length > 500) return { error: 'The note needs 1–500 characters.' };
	if (hasControl(body) || hasControl(fields.supervisorName)) {
		return { error: 'The note cannot include control characters.' };
	}
	const categoryRaw = fields.category.trim();
	const category = activityCategory(categoryRaw);
	if (categoryRaw && !category) return { error: 'That note category is not recognized.' };
	const eventAt = combineEventAt(fields.shiftDate, fields.eventTime);
	if (fields.eventTime.trim() && !eventAt)
		return { error: 'Event time needs a real hour and minute.' };
	const supervisorName = fields.supervisorName.trim();
	if (supervisorName.length > 80) return { error: 'Supervisor name needs 80 characters or fewer.' };
	const existing = fields.id.trim()
		? state.activityLog.find((entry) => entry.id === fields.id.trim())
		: undefined;
	if (fields.id.trim() && !existing) return { error: 'That note was not found.' };
	if (!existing && state.activityLog.length >= MAX_ACTIVITY) {
		return { error: 'The activity log is full. Remove a note before adding another.' };
	}
	const next: ActivityEntry = {
		id: existing?.id ?? newId('act'),
		shiftDate: fields.shiftDate,
		category,
		body,
		eventAt,
		createdAt: existing?.createdAt ?? now.toISOString(),
		includeInReport: fields.includeInReport,
		supervisorName: supervisorName || null
	};
	const activityLog = existing
		? state.activityLog.map((entry) => (entry.id === existing.id ? next : entry))
		: [...state.activityLog, next];
	return { ...state, activityLog };
}

export function applyActivityRemoval(
	state: CarrierCycleState,
	id: string
): CarrierCycleState | { error: string } {
	if (!state.activityLog.some((entry) => entry.id === id)) {
		return { error: 'That note was not found.' };
	}
	return { ...state, activityLog: state.activityLog.filter((entry) => entry.id !== id) };
}

export function applyDiscrepancy(
	state: CarrierCycleState,
	fields: {
		id: string;
		shiftDate: string;
		personalHours: string;
		officialHours: string;
		observedOn: string;
		description: string;
		requestedCorrection: string;
		status: string;
		includeInReport: boolean;
		supervisorName: string;
	}
): CarrierCycleState | { error: string } {
	if (!isCalendarDay(fields.shiftDate))
		return { error: 'The shift date needs a real calendar day.' };
	if (!isCalendarDay(fields.observedOn)) {
		return { error: 'The date you observed the discrepancy needs a real calendar day.' };
	}
	const personalRaw = fields.personalHours.trim();
	const officialRaw = fields.officialHours.trim();
	const personalUnits = personalRaw ? parseReportHours(personalRaw) : null;
	const officialUnits = officialRaw ? parseReportHours(officialRaw) : null;
	if (personalRaw && personalUnits === null) {
		return { error: 'Personally recorded hours need a decimal amount, such as 8.00.' };
	}
	if (officialRaw && officialUnits === null) {
		return { error: 'Officially reported hours need a decimal amount, such as 7.92.' };
	}
	const description = fields.description.trim();
	const requestedCorrection = fields.requestedCorrection.trim();
	if (description.length > 500 || requestedCorrection.length > 500) {
		return { error: 'Description and requested correction need 500 characters or fewer.' };
	}
	if (
		hasControl(description) ||
		hasControl(requestedCorrection) ||
		hasControl(fields.supervisorName)
	) {
		return { error: 'The discrepancy cannot include control characters.' };
	}
	const status = discrepancyStatus(fields.status);
	if (!status) return { error: 'That resolution status is not recognized.' };
	const supervisorName = fields.supervisorName.trim();
	if (supervisorName.length > 80) return { error: 'Supervisor name needs 80 characters or fewer.' };
	const existing = fields.id.trim()
		? state.discrepancies.find((entry) => entry.id === fields.id.trim())
		: undefined;
	if (fields.id.trim() && !existing) return { error: 'That discrepancy was not found.' };
	if (!existing && state.discrepancies.length >= MAX_DISCREPANCIES) {
		return { error: 'The discrepancy list is full. Remove one before adding another.' };
	}
	const next: TimekeepingDiscrepancy = {
		id: existing?.id ?? newId('gap'),
		shiftDate: fields.shiftDate,
		personalUnits,
		officialUnits,
		observedOn: fields.observedOn,
		description,
		requestedCorrection,
		status,
		includeInReport: fields.includeInReport,
		supervisorName: supervisorName || null
	};
	const discrepancies = existing
		? state.discrepancies.map((entry) => (entry.id === existing.id ? next : entry))
		: [...state.discrepancies, next];
	return { ...state, discrepancies };
}

export function applyDiscrepancyRemoval(
	state: CarrierCycleState,
	id: string
): CarrierCycleState | { error: string } {
	if (!state.discrepancies.some((entry) => entry.id === id)) {
		return { error: 'That discrepancy was not found.' };
	}
	return { ...state, discrepancies: state.discrepancies.filter((entry) => entry.id !== id) };
}
