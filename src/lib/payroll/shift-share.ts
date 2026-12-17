import type { ActivityEntry, ReportProfile, TimekeepingDiscrepancy } from './documentation';
import { formatHoursPair, type ReportCatalog, type ReportScope } from './report';

function hours(units: number | null): string {
	const pair = formatHoursPair(units);
	return pair ? `${pair.decimal} hours (${pair.hoursMinutes})` : 'Not confirmed';
}

function inScope(date: string, scope: ReportScope): boolean {
	return scope.kind === 'shift' ? date === scope.date : date >= scope.start && date <= scope.end;
}

/** A single plain-text representation for preview, messaging, download and printing. */
export function buildShiftShare(input: {
	catalog: ReportCatalog;
	profile: ReportProfile;
	activity: readonly ActivityEntry[];
	discrepancies: readonly TimekeepingDiscrepancy[];
	scope: ReportScope;
	includeNotes: boolean;
}): { text: string; filename: string } | null {
	const { catalog, profile, activity, discrepancies, scope, includeNotes } = input;
	const days = catalog.days
		.filter((day) => inScope(day.date, scope) && day.shifts.length > 0)
		.sort((a, b) => a.date.localeCompare(b.date));
	if (days.length === 0) return null;

	const lines = ['Employee Shift Report'];
	const identity = [profile.displayName, profile.position]
		.map((value) => value.trim())
		.filter(Boolean);
	if (identity.length) lines.push(identity.join(' — '));
	for (const day of days) {
		if (lines.length > 0) lines.push('');
		lines.push(`Date: ${day.date}`);
		const total = day.shifts.reduce<number | null>(
			(sum, shift) => (sum === null || shift.netUnits === null ? null : sum + shift.netUnits),
			0
		);
		const overlap = day.shifts.some((shift) => shift.reasons.includes('overlapping-shifts'));
		lines.push(`Hours worked: ${hours(overlap ? null : total)}`);
		for (const [index, shift] of day.shifts.entries()) {
			const prefix = day.shifts.length > 1 ? `Tour ${index + 1} — ` : '';
			lines.push(
				`${prefix}Begin tour: ${shift.beginTour ?? 'Not recorded'}`,
				`${prefix}End tour: ${shift.endTour ?? 'Not recorded'}`,
				`${prefix}Unpaid break: ${hours(shift.unpaidBreakUnits)}`
			);
			if (shift.outToLunch) lines.push(`Out to lunch: ${shift.outToLunch}`);
			if (shift.inFromLunch) lines.push(`In from lunch: ${shift.inFromLunch}`);
		}
		const rural = day.shifts.filter((shift) => shift.crossCraft);
		if (rural.length) {
			const ruralTotal = rural.reduce<number | null>((sum, shift) => {
				const units = shift.crossCraft?.ruralUnits ?? null;
				return sum === null || units === null ? null : sum + units;
			}, 0);
			const cityTotal = total === null || ruralTotal === null ? null : total - ruralTotal;
			lines.push(
				'Cross Craft: Yes — Rural',
				`Work performed: ${cityTotal === null ? 'Rural (split not confirmed)' : cityTotal === 0 ? 'Rural' : 'Both city and rural'}`,
				`Rural hours: ${hours(overlap ? null : ruralTotal)}`,
				`City hours: ${hours(overlap ? null : cityTotal)}`
			);
		} else {
			lines.push('Work performed: City', 'Cross Craft: Not flagged');
		}
		if (includeNotes) {
			const notes = [
				...day.shifts.flatMap((shift) => [shift.note, shift.crossCraft?.note]),
				...activity
					.filter((entry) => entry.shiftDate === day.date && entry.includeInReport)
					.map((entry) => entry.body),
				...discrepancies
					.filter((entry) => entry.shiftDate === day.date && entry.includeInReport)
					.flatMap((entry) => [entry.description, entry.requestedCorrection])
			]
				.map((note) => note?.trim())
				.filter((note): note is string => Boolean(note));
			if (notes.length) lines.push('Notes:', ...[...new Set(notes)].map((note) => `- ${note}`));
		}
	}
	// Public portfolio only: never expose the private payroll route or shift data in a URL.
	lines.push('', 'via stepweaver.dev');
	const start = scope.kind === 'shift' ? scope.date : scope.start;
	const end = scope.kind === 'shift' ? scope.date : scope.end;
	return {
		text: lines.join('\n'),
		filename: `shift-report-${start}${end === start ? '' : `-to-${end}`}.txt`
	};
}
