import {
	NotionIncompleteError,
	NotionRequestError,
	type NotionFetcher
} from '$lib/server/writing/notion';
import {
	hourNumberFromUnits,
	validateCrossCraftEntry,
	type CrossCraftAssignment
} from '$lib/payroll/cross-craft';
import { formatClock, parseClock, parseLunchLengthInput } from './clock';
import { notionPageId, PRIVATE_NOTE_MAX } from './note-write';
import { measureShift } from './shift';
import type { TimelineRecord } from './earnings';
import { parsePayrollPages } from './notion';
import { CARRIER_PAY_RULES, ruleFor } from './parameters';

const NOTION_VERSION = '2025-09-03';

export type TourEntryDraft = {
	date: string;
	/** Canonical LiteBlue decimal ring, always H.hh / HH.hh. */
	beginTour: string;
	endTour: string;
	paidLeaveHours?: number;
	lunchMinutes: number;
	lunchStart: string | null;
	amazon: boolean;
	miles: number | null;
	weightLbs: number | null;
	publishPublic: boolean;
	privateNote?: string;
	/** Null when the tour stays city-only. Omitted properties are not written. */
	crossCraft?: CrossCraftAssignment | null;
};

export type TourEntryWriteResult = { ok: true } | { ok: false; error: string };

function hasControl(value: string): boolean {
	for (let index = 0; index < value.length; index += 1) {
		if (value.charCodeAt(index) < 32) return true;
	}
	return false;
}

function calendarDay(value: string): string | null {
	const day = value.trim();
	if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
	const [year, month, date] = day.split('-').map(Number);
	if (!year || !month || !date) return null;
	if (year < 2020 || year > 2100) return null;
	const parsed = new Date(Date.UTC(year, month - 1, date));
	if (
		parsed.getUTCFullYear() !== year ||
		parsed.getUTCMonth() !== month - 1 ||
		parsed.getUTCDate() !== date
	) {
		return null;
	}
	return day;
}

function clockField(
	value: string,
	label: string
): { ok: true; ring: string } | { ok: false; error: string } {
	const trimmed = value.trim();
	if (!trimmed || hasControl(trimmed) || trimmed.length > 8) {
		return { ok: false, error: `${label} needs a USPS decimal ring such as 10.02.` };
	}
	const units = parseClock(trimmed);
	if (units === null) {
		return {
			ok: false,
			error: `${label} needs a USPS decimal ring (10.02) or a legacy HH:mm clock time.`
		};
	}
	return { ok: true, ring: formatClock(units) };
}

function lunchMinutesField(
	hasUnpaidLunch: boolean,
	rawMinutes: string
): { ok: true; minutes: number } | { ok: false; error: string } {
	if (!hasUnpaidLunch) return { ok: true, minutes: 0 };
	const trimmed = rawMinutes.trim();
	if (!trimmed) {
		return {
			ok: false,
			error: 'Enter unpaid lunch minutes, or choose no unpaid lunch.'
		};
	}
	const minutes = parseLunchLengthInput(trimmed);
	if (minutes === null) {
		return {
			ok: false,
			error: 'Lunch needs whole minutes, a hundredth-hour length such as 0.01, or 0.6 minutes.'
		};
	}
	return { ok: true, minutes };
}

/**
 * Empty stays missing. Typed 0 is a real zero. Never coerce blank to 0.
 */
export function milesField(
	value: string
): { ok: true; miles: number | null } | { ok: false; error: string } {
	const trimmed = value.trim();
	if (!trimmed) return { ok: true, miles: null };
	if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
		return { ok: false, error: 'Miles walked needs a distance with up to two decimals.' };
	}
	const miles = Number(trimmed);
	if (!Number.isFinite(miles) || miles < 0 || miles > 100) {
		return { ok: false, error: 'Miles walked needs a distance from 0 to 100.' };
	}
	return { ok: true, miles };
}

/**
 * Empty stays missing. Zero and negative are rejected — they are not weigh-ins.
 * Never coerce blank to 0.
 */
export function weightField(
	value: string
): { ok: true; weightLbs: number | null } | { ok: false; error: string } {
	const trimmed = value.trim();
	if (!trimmed) return { ok: true, weightLbs: null };
	if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
		return { ok: false, error: 'Weight needs pounds with up to two decimals.' };
	}
	const weightLbs = Number(trimmed);
	if (!Number.isFinite(weightLbs) || weightLbs <= 0 || weightLbs > 999) {
		return { ok: false, error: 'Weight needs a positive amount up to 999 lb.' };
	}
	return { ok: true, weightLbs };
}

/**
 * The legacy checkbox is now a compatibility marker for recorded journal metrics.
 * The public loader publishes only derived aggregates, never absolute weights or payroll.
 */
export function publishPublicField(
	_legacy: string | undefined,
	miles: number | null,
	weight: number | null
): boolean {
	return miles !== null || weight !== null;
}

/**
 * Validates a daily tour form. New rows always store LiteBlue decimal rings.
 * Unpaid lunch is explicit: the no-lunch state writes 0 minutes and never invents a meal.
 * Empty miles and weight stay null — they are never stored as zero.
 */
export function parseTourEntryForm(fields: {
	date: string;
	beginTour: string;
	endTour: string;
	paidLeaveHours?: string;
	unpaidLunch: string;
	lunchMinutes: string;
	lunchStart: string;
	amazon: string | undefined;
	miles: string;
	weightLbs: string;
	publishPublic: string | undefined;
	privateNote?: string;
	crossCraft?: string;
	crossCraftScope?: string;
	crossCraftRuralHours?: string;
	crossCraftNotes?: string;
	crossCraftMultiplier?: string;
	crossCraftStatus?: string;
	crossCraftAwarded?: string;
	crossCraftPaid?: string;
	crossCraftPaymentDate?: string;
	crossCraftPaymentPeriod?: string;
}): { ok: true; draft: TourEntryDraft } | { ok: false; error: string } {
	const date = calendarDay(fields.date);
	if (!date) return { ok: false, error: 'Date needs a real calendar day.' };
	const leaveInput = fields.paidLeaveHours?.trim() ?? '';
	const leaveHours = leaveInput ? Number(leaveInput) : 0;
	if (leaveInput && (!/^\d+(\.\d{1,2})?$/.test(leaveInput) || leaveHours < 0 || leaveHours > 24)) {
		return { ok: false, error: 'Paid leave needs hours from 0 to 24, with up to two decimals.' };
	}
	const leaveOnly = leaveHours > 0 && !fields.beginTour.trim() && !fields.endTour.trim();
	const begin = leaveOnly
		? { ok: true as const, ring: '' }
		: clockField(fields.beginTour, 'Begin Tour');
	if (!begin.ok) return begin;
	const end = leaveOnly ? { ok: true as const, ring: '' } : clockField(fields.endTour, 'End Tour');
	if (!end.ok) return end;
	const hasUnpaidLunch = fields.unpaidLunch === 'yes';
	if (
		leaveOnly &&
		(hasUnpaidLunch ||
			fields.lunchStart.trim() ||
			fields.crossCraft === 'on' ||
			fields.crossCraft === 'true')
	) {
		return { ok: false, error: 'Leave-only days cannot include a meal or work assignment.' };
	}
	const lunch = lunchMinutesField(hasUnpaidLunch, fields.lunchMinutes);
	if (!lunch.ok) return lunch;
	let lunchStart: string | null = null;
	if (hasUnpaidLunch && fields.lunchStart.trim()) {
		const start = clockField(fields.lunchStart, 'Lunch start');
		if (!start.ok) return start;
		lunchStart = start.ring;
	} else if (!hasUnpaidLunch && fields.lunchStart.trim()) {
		return { ok: false, error: 'Clear lunch start when there is no unpaid lunch.' };
	}
	const miles = milesField(fields.miles);
	if (!miles.ok) return miles;
	if (leaveOnly && miles.miles !== null) {
		return { ok: false, error: 'Leave-only days cannot include work mileage.' };
	}
	const weight = weightField(fields.weightLbs);
	if (!weight.ok) return weight;
	const privateNote = fields.privateNote ?? '';
	const invalidNote = Array.from(privateNote).some((char) => {
		const code = char.charCodeAt(0);
		return code < 32 && code !== 9 && code !== 10 && code !== 13;
	});
	if (privateNote.length > PRIVATE_NOTE_MAX || invalidNote) {
		return { ok: false, error: 'Private note is too long or contains invalid characters.' };
	}
	const draft: TourEntryDraft = {
		date,
		beginTour: begin.ring,
		endTour: end.ring,
		lunchMinutes: lunch.minutes,
		lunchStart,
		amazon: !leaveOnly && (fields.amazon === 'on' || fields.amazon === 'true'),
		...(leaveHours > 0 ? { paidLeaveHours: leaveHours } : {}),
		miles: miles.miles,
		weightLbs: weight.weightLbs,
		publishPublic: publishPublicField(fields.publishPublic, miles.miles, weight.weightLbs)
	};
	if (privateNote) draft.privateNote = privateNote;
	if (leaveOnly) return { ok: true, draft };
	const measured = measureShift(
		{
			date: draft.date,
			start: draft.beginTour,
			end: draft.endTour,
			lunchMinutes: draft.lunchMinutes,
			lunchStart: draft.lunchStart
		},
		ruleFor(draft.date, CARRIER_PAY_RULES)
	);
	if (measured.status === 'incomplete' && measured.paidUnits === null) {
		const reason = measured.reasons[0] ?? 'invalid';
		if (reason === 'lunch-longer-than-shift') {
			return { ok: false, error: 'Unpaid lunch is longer than the tour.' };
		}
		if (reason === 'lunch-outside-shift' || reason === 'lunch-contradiction') {
			return { ok: false, error: 'Lunch start must fall inside the tour.' };
		}
		if (reason === 'invalid-clock') {
			return { ok: false, error: 'Begin Tour and End Tour need valid clock rings.' };
		}
		return { ok: false, error: 'That tour could not be measured from the clock rings.' };
	}
	const crossCraft = validateCrossCraftEntry(
		{
			enabled: fields.crossCraft === 'on' || fields.crossCraft === 'true',
			scope: fields.crossCraftScope ?? '',
			ruralHours: fields.crossCraftRuralHours ?? '',
			notes: fields.crossCraftNotes ?? '',
			multiplier: fields.crossCraftMultiplier ?? '',
			status: fields.crossCraftStatus ?? '',
			awarded: fields.crossCraftAwarded ?? '',
			paid: fields.crossCraftPaid ?? '',
			paymentDate: fields.crossCraftPaymentDate ?? '',
			paymentPayPeriod: fields.crossCraftPaymentPeriod ?? ''
		},
		measured.paidUnits
	);
	if (!crossCraft.ok) return crossCraft;
	draft.crossCraft = crossCraft.assignment;
	return { ok: true, draft };
}

export function workAssignmentProperties(
	assignment: CrossCraftAssignment | null,
	mode: 'create' | 'patch'
): Record<string, unknown> {
	if (!assignment) {
		return {
			'Work Performed': { select: { name: 'City' } },
			...(mode === 'patch' ? { 'Cross Craft': { checkbox: false } } : {})
		};
	}
	const properties: Record<string, unknown> = {
		'Work Performed': { select: { name: assignment.scope === 'partial' ? 'Both' : 'Rural' } },
		'Cross Craft': { checkbox: true },
		'Cross Craft Scope': {
			rich_text: richText(assignment.scope === 'partial' ? 'partial' : 'full')
		}
	};
	if (assignment.scope === 'partial' && assignment.partialRuralUnits !== null) {
		properties['Cross Craft Rural Hours'] = {
			number: hourNumberFromUnits(assignment.partialRuralUnits)
		};
	} else if (mode === 'patch') {
		properties['Cross Craft Rural Hours'] = { number: null };
	}
	return properties;
}

/** Grievance metadata is edited deliberately, never as a side effect of work entry. */
export function grievanceProperties(assignment: CrossCraftAssignment): Record<string, unknown> {
	return {
		'Cross Craft Notes': { rich_text: richText(assignment.notes ?? '') },
		'Cross Craft Multiplier': {
			number: (assignment.remedyMultiplierHundredths ?? 50) / 100
		},
		'Cross Craft Status': { rich_text: richText(assignment.status) },
		'Cross Craft Awarded': {
			number: assignment.awardedCents === null ? null : assignment.awardedCents / 100
		},
		'Cross Craft Paid': {
			number: assignment.paidCents === null ? null : assignment.paidCents / 100
		},
		'Cross Craft Payment Date': {
			date: assignment.paymentDate ? { start: assignment.paymentDate } : null
		},
		'Cross Craft Payment Period': { rich_text: richText(assignment.paymentPayPeriod ?? '') }
	};
}

function richText(content: string) {
	return content ? [{ type: 'text', text: { content } }] : [];
}

export function tourEntryCreateBody(
	parent: { databaseId: string; dataSourceId: string },
	draft: TourEntryDraft
) {
	const properties: Record<string, unknown> = {
		Title: { title: richText(`${draft.beginTour ? 'Tour' : 'Paid leave'} ${draft.date}`) },
		Date: { date: { start: draft.date } },
		'Start Time': { rich_text: richText(draft.beginTour) },
		'End Time': { rich_text: richText(draft.endTour) },
		'Lunch Minutes': { number: draft.lunchMinutes },
		'Lunch Start': { rich_text: richText(draft.lunchStart ?? '') },
		'Amazon Delivery': { checkbox: draft.amazon },
		'Publish Public': { checkbox: draft.publishPublic }
	};
	if (draft.miles !== null) {
		properties['Miles Walked'] = { number: draft.miles };
	}
	if (draft.weightLbs !== null) {
		properties['Weight Lbs'] = { number: draft.weightLbs };
	}
	if (draft.privateNote) properties['Private Note'] = { rich_text: richText(draft.privateNote) };
	if (draft.paidLeaveHours) properties['Paid Leave Hours'] = { number: draft.paidLeaveHours };
	if (draft.beginTour)
		Object.assign(properties, workAssignmentProperties(draft.crossCraft ?? null, 'create'));
	return {
		parent: parent.dataSourceId
			? { type: 'data_source_id', data_source_id: parent.dataSourceId }
			: { type: 'database_id', database_id: parent.databaseId },
		properties
	};
}

function dataSourceId(body: unknown): string {
	if (
		!body ||
		typeof body !== 'object' ||
		!Array.isArray((body as { data_sources?: unknown }).data_sources)
	) {
		return '';
	}
	for (const source of (body as { data_sources: unknown[] }).data_sources) {
		if (!source || typeof source !== 'object') continue;
		const id = (source as { id?: unknown }).id;
		if (typeof id === 'string' && id) return id;
	}
	return '';
}

/**
 * Adds one Carrier's Log tour page. It does not patch historical rows or
 * reinterpret HH:mm rings already on file.
 */
export async function appendTourEntry(options: {
	fetcher: NotionFetcher;
	apiKey: string;
	databaseId: string;
	fields: {
		date: string;
		beginTour: string;
		endTour: string;
		paidLeaveHours?: string;
		unpaidLunch: string;
		lunchMinutes: string;
		lunchStart: string;
		amazon: string | undefined;
		miles: string;
		weightLbs: string;
		publishPublic: string | undefined;
		privateNote?: string;
		crossCraft?: string;
		crossCraftScope?: string;
		crossCraftRuralHours?: string;
		crossCraftNotes?: string;
		crossCraftMultiplier?: string;
		crossCraftStatus?: string;
		crossCraftAwarded?: string;
		crossCraftPaid?: string;
		crossCraftPaymentDate?: string;
		crossCraftPaymentPeriod?: string;
	};
}): Promise<TourEntryWriteResult> {
	const parsed = parseTourEntryForm(options.fields);
	if (!parsed.ok) return parsed;
	const draft = parsed.draft;
	try {
		const retrieved = await options.fetcher(
			`https://api.notion.com/v1/databases/${options.databaseId}`,
			{
				headers: {
					Authorization: `Bearer ${options.apiKey}`,
					'Notion-Version': NOTION_VERSION
				}
			}
		);
		if (!retrieved.ok) {
			return { ok: false, error: "The Carrier's Log could not be read. No row was added." };
		}
		const schema = (await retrieved.json()) as unknown;
		const created = await options.fetcher('https://api.notion.com/v1/pages', {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${options.apiKey}`,
				'Notion-Version': NOTION_VERSION,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify(
				tourEntryCreateBody(
					{ databaseId: options.databaseId, dataSourceId: dataSourceId(schema) },
					draft
				)
			)
		});
		if (!created.ok || created.status >= 300) {
			return {
				ok: false,
				error: draft.crossCraft
					? "The tour was not saved. Cross-craft columns may be missing from the Carrier's Log. Existing rows were not changed."
					: draft.paidLeaveHours
						? "The entry was not saved. Check that the Carrier's Log has a Paid Leave Hours number property."
						: 'The tour was not saved. Existing rows were not changed.'
			};
		}
		return { ok: true };
	} catch (error) {
		if (error instanceof NotionRequestError) console.error(error.operation, error.status);
		else if (error instanceof NotionIncompleteError) console.error(error.operation);
		else console.error('payroll-entry');
		return { ok: false, error: 'The tour was not saved. Existing rows were not changed.' };
	}
}

function dataSourceIds(body: unknown): string[] {
	if (!body || typeof body !== 'object') return [];
	const sources = (body as { data_sources?: unknown }).data_sources;
	if (!Array.isArray(sources)) return [];
	const ids: string[] = [];
	for (const source of sources) {
		if (!source || typeof source !== 'object') continue;
		const id = (source as { id?: unknown }).id;
		if (typeof id === 'string' && id) ids.push(id);
	}
	return ids;
}

function pageBelongsToDatabase(
	page: unknown,
	databaseId: string,
	allowedDataSources: readonly string[]
): boolean {
	if (!page || typeof page !== 'object') return false;
	const parent = (page as { parent?: unknown }).parent;
	if (!parent || typeof parent !== 'object') return false;
	const typed = parent as { type?: unknown; database_id?: unknown; data_source_id?: unknown };
	if (typed.type === 'database_id' && typed.database_id === databaseId) return true;
	return (
		typed.type === 'data_source_id' &&
		typeof typed.data_source_id === 'string' &&
		allowedDataSources.includes(typed.data_source_id)
	);
}

/**
 * Patches cross-craft fields on an existing Carrier's Log page.
 * Clock rings, notes, and Field Journal columns are left unchanged.
 */
export async function updateTourCrossCraft(options: {
	fetcher: NotionFetcher;
	apiKey: string;
	databaseId: string;
	fields: {
		pageId: string;
		grievanceOnly?: boolean;
		crossCraft?: string;
		crossCraftScope?: string;
		crossCraftRuralHours?: string;
		crossCraftNotes?: string;
		crossCraftMultiplier?: string;
		crossCraftStatus?: string;
		crossCraftAwarded?: string;
		crossCraftPaid?: string;
		crossCraftPaymentDate?: string;
		crossCraftPaymentPeriod?: string;
	};
}): Promise<TourEntryWriteResult> {
	const pageId = notionPageId(options.fields.pageId);
	if (!pageId) return { ok: false, error: 'That tour row could not be identified.' };
	const form = {
		enabled: options.fields.crossCraft === 'on' || options.fields.crossCraft === 'true',
		scope: options.fields.crossCraftScope ?? '',
		ruralHours: options.fields.crossCraftRuralHours ?? '',
		notes: options.fields.crossCraftNotes ?? '',
		multiplier: options.fields.crossCraftMultiplier ?? '',
		status: options.fields.crossCraftStatus ?? '',
		awarded: options.fields.crossCraftAwarded ?? '',
		paid: options.fields.crossCraftPaid ?? '',
		paymentDate: options.fields.crossCraftPaymentDate ?? '',
		paymentPayPeriod: options.fields.crossCraftPaymentPeriod ?? ''
	};
	try {
		const schemaResponse = await options.fetcher(
			`https://api.notion.com/v1/databases/${options.databaseId}`,
			{
				headers: {
					Authorization: `Bearer ${options.apiKey}`,
					'Notion-Version': NOTION_VERSION
				}
			}
		);
		if (!schemaResponse.ok) {
			return {
				ok: false,
				error: "The Carrier's Log could not be read. The cross-craft record was not saved."
			};
		}
		const allowedDataSources = dataSourceIds(await schemaResponse.json());
		const retrieved = await options.fetcher(`https://api.notion.com/v1/pages/${pageId}`, {
			headers: {
				Authorization: `Bearer ${options.apiKey}`,
				'Notion-Version': NOTION_VERSION
			}
		});
		if (!retrieved.ok) {
			return {
				ok: false,
				error: 'That tour row could not be read. The cross-craft record was not saved.'
			};
		}
		const page = await retrieved.json();
		if (!pageBelongsToDatabase(page, options.databaseId, allowedDataSources)) {
			return {
				ok: false,
				error: "That tour row is outside the Carrier's Log. The cross-craft record was not saved."
			};
		}
		let shift: Extract<TimelineRecord, { kind: 'shift' }> | undefined;
		try {
			shift = parsePayrollPages([page]).records.find((record) => record.kind === 'shift');
		} catch {
			shift = undefined;
		}
		if (!shift) {
			return {
				ok: false,
				error: 'That tour row has no usable date. The cross-craft record was not saved.'
			};
		}
		const measured = measureShift(
			{
				date: shift.date,
				start: shift.start,
				end: shift.end,
				lunchMinutes: shift.lunchMinutes,
				lunchStart: shift.lunchStart
			},
			ruleFor(shift.date, CARRIER_PAY_RULES)
		);
		// A grievance edit cannot change the recorded work assignment.
		if (options.fields.grievanceOnly) {
			if (!shift.crossCraft || shift.crossCraft.scope === 'invalid') {
				return { ok: false, error: 'Save the work assignment before editing its grievance.' };
			}
			form.enabled = true;
			form.scope = shift.crossCraft.scope;
			form.ruralHours =
				shift.crossCraft.partialRuralUnits === null
					? ''
					: String(hourNumberFromUnits(shift.crossCraft.partialRuralUnits));
		}
		const crossCraft = validateCrossCraftEntry(form, measured.paidUnits);
		if (!crossCraft.ok) return crossCraft;
		if (crossCraft.assignment && measured.paidUnits === null) {
			return {
				ok: false,
				error: 'Paid work hours are not known, so rural hours were not saved.'
			};
		}
		const patched = await options.fetcher(`https://api.notion.com/v1/pages/${pageId}`, {
			method: 'PATCH',
			headers: {
				Authorization: `Bearer ${options.apiKey}`,
				'Notion-Version': NOTION_VERSION,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({
				properties:
					options.fields.grievanceOnly && crossCraft.assignment
						? grievanceProperties(crossCraft.assignment)
						: workAssignmentProperties(crossCraft.assignment, 'patch')
			})
		});
		if (!patched.ok || patched.status >= 300) {
			return {
				ok: false,
				error:
					"The cross-craft record was not saved. Clock rings were not changed. Cross-craft columns may be missing from the Carrier's Log."
			};
		}
		return { ok: true };
	} catch (error) {
		if (error instanceof NotionRequestError) console.error(error.operation, error.status);
		else if (error instanceof NotionIncompleteError) console.error(error.operation);
		else console.error('payroll-cross-craft');
		return {
			ok: false,
			error: 'The cross-craft record was not saved. Clock rings were not changed.'
		};
	}
}
