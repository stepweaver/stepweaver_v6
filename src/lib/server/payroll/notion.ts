import { assignmentFromStored, type CrossCraftAssignment } from '$lib/payroll/cross-craft';
import type { TimelineRecord } from './earnings';
import { isAmazonTour } from './amazon';

/**
 * Clock-ring columns, work-type checkbox, private incident notes, and Field Journal
 * fields used only on the signed-in CarrierCycle page.
 * Hours Worked and Night Hours are not read.
 * Sunday tours are Amazon automatically; the checkbox also marks non-Sunday tours.
 * Private Note is documentation only — never an input to pay calculations.
 * Miles Walked, Weight Lbs, and Publish Public stay off the public Field Journal
 * response; individual weigh-ins are never sent to the public page.
 */
export const PAYROLL_PROPERTY_NAMES = [
	'Date',
	'Start Time',
	'End Time',
	'Lunch Minutes',
	'Lunch Start',
	'Amazon Delivery',
	'Private Note',
	'Miles Walked',
	'Weight Lbs',
	'Publish Public'
] as const;

/**
 * Optional Carrier's Log columns. A database that does not have them yet
 * still loads. Missing values mean the tour is city-only.
 * Full-shift rural hours are not stored here; they are derived from paid work.
 */
export const LEAVE_PROPERTY_NAMES = ['Paid Leave Hours'] as const;

export const CROSS_CRAFT_PROPERTY_NAMES = [
	'Work Performed',
	'Cross Craft',
	'Cross Craft Target',
	'Cross Craft Scope',
	'Cross Craft Rural Hours',
	'Cross Craft Notes',
	'Cross Craft Multiplier',
	'Cross Craft Status',
	'Cross Craft Awarded',
	'Cross Craft Paid',
	'Cross Craft Payment Date',
	'Cross Craft Payment Period'
] as const;

function record(value: unknown): Record<string, unknown> | null {
	if (!value || typeof value !== 'object') return null;
	return value as Record<string, unknown>;
}

function dateValue(property: unknown): string | null {
	const body = record(property);
	const date = body ? record(body.date) : null;
	const start = date?.start;
	if (typeof start !== 'string') return null;
	const day = start.trim().slice(0, 10);
	return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

function richValue(property: unknown): string | null {
	const body = record(property);
	const parts = body?.rich_text;
	if (!Array.isArray(parts)) return null;
	const text = parts
		.map((part) => {
			const item = record(part);
			return typeof item?.plain_text === 'string' ? item.plain_text : '';
		})
		.join('')
		.trim();
	return text || null;
}

function numberValue(property: unknown): number | null {
	const body = record(property);
	if (!body || !('number' in body)) return null;
	return typeof body.number === 'number' ? body.number : null;
}

function checkboxValue(property: unknown): boolean {
	const body = record(property);
	return body?.checkbox === true;
}

function crossCraftAssignment(
	properties: Record<string, unknown>
): CrossCraftAssignment | undefined {
	const selected = record(record(properties['Work Performed'])?.select)?.name;
	const scope = selected === 'Both' ? 'partial' : selected === 'Rural' ? 'full' : null;
	if (selected === 'City' || (!scope && !checkboxValue(properties['Cross Craft']))) {
		return undefined;
	}
	const payment = dateValue(properties['Cross Craft Payment Date']);
	return assignmentFromStored({
		target: richValue(properties['Cross Craft Target']),
		scope: scope ?? richValue(properties['Cross Craft Scope']),
		ruralHours: numberValue(properties['Cross Craft Rural Hours']),
		notes: richValue(properties['Cross Craft Notes']),
		multiplier: numberValue(properties['Cross Craft Multiplier']),
		status: richValue(properties['Cross Craft Status']),
		awarded: numberValue(properties['Cross Craft Awarded']),
		paid: numberValue(properties['Cross Craft Paid']),
		paymentDate: payment,
		paymentPayPeriod: richValue(properties['Cross Craft Payment Period'])
	});
}

export function parsePayrollPages(pages: readonly unknown[]): {
	records: TimelineRecord[];
	undated: number;
} {
	const records: TimelineRecord[] = [];
	let undated = 0;
	for (const page of pages) {
		const body = record(page);
		const properties = body ? record(body.properties) : null;
		if (!properties) throw new Error('Payroll page was incomplete');
		const date = dateValue(properties.Date);
		if (!date) {
			undated += 1;
			continue;
		}
		const pageId = typeof body?.id === 'string' && body.id.trim() ? body.id.trim() : null;
		const start = richValue(properties['Start Time']);
		const end = richValue(properties['End Time']);
		const leaveHours = numberValue(properties['Paid Leave Hours']);
		if (leaveHours !== null && leaveHours !== 0) {
			const units = Math.round(leaveHours * 100);
			// Invalid explicit leave must block an estimate, not disappear as zero.
			const valid =
				Number.isFinite(leaveHours) &&
				leaveHours > 0 &&
				leaveHours <= 24 &&
				Math.abs(leaveHours * 100 - units) < 1e-8;
			records.push({ kind: 'paid-leave', date, paidUnits: valid ? units : -1 });
			// Leave without clock rings is not an incomplete work tour. A partial
			// tour still needs both rings and meal details, as before.
			if (start === null && end === null) continue;
		}
		const crossCraft = crossCraftAssignment(properties);
		records.push({
			kind: 'shift',
			date,
			start,
			end,
			lunchMinutes: numberValue(properties['Lunch Minutes']),
			lunchStart: richValue(properties['Lunch Start']),
			amazon: isAmazonTour({
				date,
				start,
				end,
				amazon: checkboxValue(properties['Amazon Delivery'])
			}),
			pageId,
			privateNote: richValue(properties['Private Note']),
			miles: numberValue(properties['Miles Walked']),
			weightLbs: numberValue(properties['Weight Lbs']),
			publishPublic: checkboxValue(properties['Publish Public']),
			...(crossCraft ? { crossCraft } : {})
		});
	}
	return { records, undated };
}
