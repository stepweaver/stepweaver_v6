/**
 * Employee-maintained shift notes and timekeeping discrepancies.
 * Hours are USPS hundredths (100 units = 1.00 hour). No pay rates or earnings.
 */

export const ACTIVITY_CATEGORIES = [
	'general',
	'assignment',
	'additional-assignment',
	'supervisor',
	'break',
	'delay',
	'discrepancy',
	'correction'
] as const;

export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number];

export const ACTIVITY_CATEGORY_LABEL: Record<ActivityCategory, string> = {
	general: 'General note',
	assignment: 'Work assignment',
	'additional-assignment': 'Additional assignment',
	supervisor: 'Supervisor communication',
	break: 'Break or lunch',
	delay: 'Delay or interruption',
	discrepancy: 'Timekeeping discrepancy',
	correction: 'Correction or resolution'
};

export const DISCREPANCY_STATUSES = ['open', 'correction-requested', 'resolved'] as const;

export type DiscrepancyStatus = (typeof DISCREPANCY_STATUSES)[number];

export const DISCREPANCY_STATUS_LABEL: Record<DiscrepancyStatus, string> = {
	open: 'Open',
	'correction-requested': 'Correction requested',
	resolved: 'Resolved'
};

export type ActivityEntry = {
	id: string;
	shiftDate: string;
	/** Null when the employee did not categorize the note. */
	category: ActivityCategory | null;
	body: string;
	/** When the event happened. Null when the employee did not set a time. */
	eventAt: string | null;
	/** When the entry was written. Distinct from eventAt. */
	createdAt: string;
	includeInReport: boolean;
	supervisorName: string | null;
};

export type TimekeepingDiscrepancy = {
	id: string;
	shiftDate: string;
	/** Personally recorded hours, in hundredths. Null when not entered. */
	personalUnits: number | null;
	/** Officially reported hours, in hundredths. Null when not entered. Never assumed. */
	officialUnits: number | null;
	observedOn: string;
	description: string;
	requestedCorrection: string;
	status: DiscrepancyStatus;
	includeInReport: boolean;
	supervisorName: string | null;
};

export type ReportProfile = {
	displayName: string;
	position: string;
	station: string;
};

export const EMPTY_REPORT_PROFILE: ReportProfile = {
	displayName: '',
	position: '',
	station: ''
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const EVENT_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const CREATED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?Z$/;

/** Discrepancy totals can cover a week. A single ring cannot. */
const MAX_HOUR_UNITS = 20_000;

export function emptyReportProfile(): ReportProfile {
	return { ...EMPTY_REPORT_PROFILE };
}

export function isCalendarDay(value: string): boolean {
	if (!ISO_DATE.test(value)) return false;
	const [year, month, day] = value.split('-').map(Number);
	const date = new Date(Date.UTC(year, month - 1, day));
	return (
		date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
	);
}

/**
 * Parse a decimal hour amount into hundredths.
 * Uses the same 0.01-hour unit as the payroll clock, with a higher cap than a single ring.
 * Blank means "not entered" — not zero.
 */
export function parseReportHours(raw: string): number | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	if (!/^\d{1,3}(\.\d{1,2})?$/.test(trimmed)) return null;
	const value = Number(trimmed);
	if (!Number.isFinite(value) || value < 0) return null;
	const units = Math.round(value * 100);
	if (Math.abs(value * 100 - units) > 1e-6 || units > MAX_HOUR_UNITS) return null;
	return units;
}

/**
 * Personally recorded hours minus officially reported hours.
 * Null when either side was not entered. This is a difference, not a violation.
 */
export function discrepancyDifference(
	personalUnits: number | null,
	officialUnits: number | null
): number | null {
	if (personalUnits === null || officialUnits === null) return null;
	if (!Number.isInteger(personalUnits) || !Number.isInteger(officialUnits)) return null;
	return personalUnits - officialUnits;
}

function cleanText(value: string, max: number): string | null {
	if (value.length > max) return null;
	for (let index = 0; index < value.length; index += 1) {
		const code = value.charCodeAt(index);
		if (code < 32 && code !== 9 && code !== 10 && code !== 13) return null;
	}
	return value.trim();
}

export function activityCategory(value: string): ActivityCategory | null {
	const trimmed = value.trim();
	if (!trimmed) return null;
	return ACTIVITY_CATEGORIES.find((category) => category === trimmed) ?? null;
}

export function discrepancyStatus(value: string): DiscrepancyStatus | null {
	return DISCREPANCY_STATUSES.find((status) => status === value.trim()) ?? null;
}

export function parseReportProfile(fields: {
	displayName: string;
	position: string;
	station: string;
}): ReportProfile | { error: string } {
	const displayName = cleanText(fields.displayName, 80);
	const position = cleanText(fields.position, 80);
	const station = cleanText(fields.station, 80);
	if (displayName === null || position === null || station === null) {
		return {
			error: 'Name, position, and station need 80 characters or fewer and no control characters.'
		};
	}
	return { displayName, position, station };
}

export function combineEventAt(date: string, time: string): string | null {
	const trimmed = time.trim();
	if (!trimmed) return null;
	if (!isCalendarDay(date)) return null;
	const match = /^(\d{2}):(\d{2})$/.exec(trimmed);
	if (!match) return null;
	const hour = Number(match[1]);
	const minute = Number(match[2]);
	if (hour > 23 || minute > 59) return null;
	return `${date}T${match[1]}:${match[2]}`;
}

export function eventTimePart(eventAt: string | null): string {
	if (!eventAt) return '';
	const match = /T(\d{2}:\d{2})$/.exec(eventAt);
	return match?.[1] ?? '';
}

function asRecord(value: unknown): Record<string, unknown> | null {
	if (!value || typeof value !== 'object') return null;
	return value as Record<string, unknown>;
}

export function activityEntryFromUnknown(value: unknown): ActivityEntry | null {
	const record = asRecord(value);
	if (!record) return null;
	if (typeof record.id !== 'string' || !/^[a-z0-9-]{4,40}$/i.test(record.id)) return null;
	if (typeof record.shiftDate !== 'string' || !isCalendarDay(record.shiftDate)) return null;
	if (typeof record.body !== 'string') return null;
	const body = cleanText(record.body, 500);
	if (!body) return null;
	let category: ActivityCategory | null = null;
	if (record.category !== null && record.category !== undefined) {
		if (typeof record.category !== 'string') return null;
		category = activityCategory(record.category);
		if (record.category.trim() && !category) return null;
	}
	let eventAt: string | null = null;
	if (record.eventAt !== null && record.eventAt !== undefined) {
		if (typeof record.eventAt !== 'string' || !EVENT_AT.test(record.eventAt)) return null;
		if (!isCalendarDay(record.eventAt.slice(0, 10))) return null;
		eventAt = record.eventAt;
	}
	if (typeof record.createdAt !== 'string' || !CREATED_AT.test(record.createdAt)) return null;
	if (typeof record.includeInReport !== 'boolean') return null;
	let supervisorName: string | null = null;
	if (record.supervisorName !== null && record.supervisorName !== undefined) {
		if (typeof record.supervisorName !== 'string') return null;
		supervisorName = cleanText(record.supervisorName, 80);
		if (supervisorName === null) return null;
		if (!supervisorName) supervisorName = null;
	}
	return {
		id: record.id,
		shiftDate: record.shiftDate,
		category,
		body,
		eventAt,
		createdAt: record.createdAt,
		includeInReport: record.includeInReport,
		supervisorName
	};
}

export function discrepancyFromUnknown(value: unknown): TimekeepingDiscrepancy | null {
	const record = asRecord(value);
	if (!record) return null;
	if (typeof record.id !== 'string' || !/^[a-z0-9-]{4,40}$/i.test(record.id)) return null;
	if (typeof record.shiftDate !== 'string' || !isCalendarDay(record.shiftDate)) return null;
	if (typeof record.observedOn !== 'string' || !isCalendarDay(record.observedOn)) return null;
	const personalUnits = optionalUnits(record.personalUnits);
	const officialUnits = optionalUnits(record.officialUnits);
	if (personalUnits === undefined || officialUnits === undefined) return null;
	if (typeof record.description !== 'string' || typeof record.requestedCorrection !== 'string') {
		return null;
	}
	const description = cleanText(record.description, 500);
	const requestedCorrection = cleanText(record.requestedCorrection, 500);
	if (description === null || requestedCorrection === null) return null;
	if (typeof record.status !== 'string') return null;
	const status = discrepancyStatus(record.status);
	if (!status) return null;
	if (typeof record.includeInReport !== 'boolean') return null;
	let supervisorName: string | null = null;
	if (record.supervisorName !== null && record.supervisorName !== undefined) {
		if (typeof record.supervisorName !== 'string') return null;
		supervisorName = cleanText(record.supervisorName, 80);
		if (supervisorName === null) return null;
		if (!supervisorName) supervisorName = null;
	}
	return {
		id: record.id,
		shiftDate: record.shiftDate,
		personalUnits,
		officialUnits,
		observedOn: record.observedOn,
		description,
		requestedCorrection,
		status,
		includeInReport: record.includeInReport,
		supervisorName
	};
}

function optionalUnits(value: unknown): number | null | undefined {
	if (value === null) return null;
	if (
		typeof value !== 'number' ||
		!Number.isInteger(value) ||
		value < 0 ||
		value > MAX_HOUR_UNITS
	) {
		return undefined;
	}
	return value;
}

export function reportProfileFromUnknown(value: unknown): ReportProfile | null {
	const record = asRecord(value);
	if (!record) return null;
	if (
		typeof record.displayName !== 'string' ||
		typeof record.position !== 'string' ||
		typeof record.station !== 'string'
	) {
		return null;
	}
	const parsed = parseReportProfile({
		displayName: record.displayName,
		position: record.position,
		station: record.station
	});
	if ('error' in parsed) return null;
	return parsed;
}
