/**
 * View-model helpers for the CarrierCycle workspace. Framework-free.
 */
import type {
	ActivityEntry,
	ReportProfile,
	TimekeepingDiscrepancy
} from '$lib/payroll/documentation';
import { formatUnits } from '$lib/server/payroll/present';
import {
	deriveAssignmentStatus,
	holdDownReminders,
	terminologyLabel,
	type AssignmentDayStatus,
	type HoldDownReminder,
	type HoldDownRequest
} from './holddown';
import { addCalendarDays, monthGrid, serviceWeekStart, uspsPayPeriod } from './calendar';
import {
	resolveDay,
	type AttendanceStatus,
	type DayScheduleView,
	type ScheduleConfig,
	type ScheduledStatus
} from './schedule';
import type { CarrierCycleState } from './state';

export type WorkspaceTab = 'schedule' | 'timecard' | 'earnings';

export type CalendarCell = DayScheduleView & {
	inMonth: boolean;
	isToday: boolean;
	workedHours: string | null;
	assignment: AssignmentDayStatus;
	assignmentLabel: string;
};

export type DayDetail = CalendarCell & {
	pendingLabels: string[];
	activeLabel: string | null;
	conflict: boolean;
};

export type CarrierWorkspaceView = {
	tab: WorkspaceTab;
	today: string;
	monthLabel: string;
	year: number;
	month: number;
	prevMonth: { year: number; month: number };
	nextMonth: { year: number; month: number };
	cells: CalendarCell[];
	selected: DayDetail | null;
	reminders: HoldDownReminder[];
	holdDowns: HoldDownRequest[];
	terminology: CarrierCycleState['terminology'];
	scheduleMode: ScheduleConfig['mode'];
	assignmentForWeek: { date: string; status: AssignmentDayStatus; label: string }[];
	reportProfile: ReportProfile;
	activityLog: ActivityEntry[];
	discrepancies: TimekeepingDiscrepancy[];
};

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
	const index = year * 12 + (month - 1) + delta;
	return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

function hoursByDate(
	days: readonly { date: string; workedHours: string | null }[]
): Map<string, string | null> {
	return new Map(days.map((day) => [day.date, day.workedHours]));
}

export function presentCarrierWorkspace(options: {
	state: CarrierCycleState;
	today: string;
	tab?: WorkspaceTab;
	month?: string;
	selectedDate?: string;
	timecardDays?: readonly { date: string; workedHours: string | null }[];
}): CarrierWorkspaceView {
	const tab = options.tab ?? 'timecard';
	const monthSource =
		options.month && /^\d{4}-\d{2}$/.test(options.month)
			? options.month
			: options.today.slice(0, 7);
	const year = Number(monthSource.slice(0, 4));
	const month = Number(monthSource.slice(5, 7));
	const selectedDate = options.selectedDate ?? options.today;
	const hours = hoursByDate(options.timecardDays ?? []);
	const grid = monthGrid(year, month);
	const cells: CalendarCell[] = grid.map((date) => {
		const day = resolveDay(date, options.state.schedule, options.state.attendance, {
			verifiedPaydays: options.state.verifiedPaydays
		});
		const assignment = deriveAssignmentStatus(date, options.state.holdDowns);
		return {
			...day,
			inMonth: date.startsWith(monthSource),
			isToday: date === options.today,
			workedHours: hours.get(date) ?? null,
			assignment: assignment.status,
			assignmentLabel: terminologyLabel(assignment.status, options.state.terminology)
		};
	});
	const selectedCell = cells.find((cell) => cell.date === selectedDate) ?? null;
	const selectedAssignment = deriveAssignmentStatus(selectedDate, options.state.holdDowns);
	const selected: DayDetail | null = selectedCell
		? {
				...selectedCell,
				pendingLabels: selectedAssignment.pending.map((row) => row.label),
				activeLabel: selectedAssignment.active?.label ?? null,
				conflict: selectedAssignment.conflicts.length > 1
			}
		: null;

	const weekStart = serviceWeekStart(selectedDate);
	const assignmentForWeek = [];
	for (let offset = 0; offset < 7; offset += 1) {
		const date = addCalendarDays(weekStart, offset);
		const status = deriveAssignmentStatus(date, options.state.holdDowns);
		assignmentForWeek.push({
			date,
			status: status.status,
			label: terminologyLabel(status.status, options.state.terminology)
		});
	}

	const monthNames = [
		'January',
		'February',
		'March',
		'April',
		'May',
		'June',
		'July',
		'August',
		'September',
		'October',
		'November',
		'December'
	];

	return {
		tab,
		today: options.today,
		monthLabel: `${monthNames[month - 1]} ${year}`,
		year,
		month,
		prevMonth: shiftMonth(year, month, -1),
		nextMonth: shiftMonth(year, month, 1),
		cells,
		selected,
		reminders: holdDownReminders(options.today, options.state.holdDowns),
		holdDowns: options.state.holdDowns,
		terminology: options.state.terminology,
		scheduleMode: options.state.schedule.mode,
		assignmentForWeek,
		reportProfile: options.state.reportProfile,
		activityLog: options.state.activityLog,
		discrepancies: options.state.discrepancies
	};
}

export function scheduledShort(status: ScheduledStatus): string {
	if (status === 'scheduled-work') return 'WORK';
	if (status === 'scheduled-off') return 'NSD';
	return '?';
}

export function attendanceShort(status: AttendanceStatus): string {
	switch (status) {
		case 'worked':
			return 'WORKED';
		case 'confirmed-off':
			return 'OFF';
		case 'annual-leave':
			return 'AL';
		case 'sick-leave':
			return 'SL';
		case 'other-leave':
			return 'LV';
		default:
			return '?';
	}
}

export function payPeriodLabel(isoDate: string): string {
	const period = uspsPayPeriod(isoDate);
	return `PP ${period.payPeriod} / W${period.week}`;
}

export { formatUnits };
