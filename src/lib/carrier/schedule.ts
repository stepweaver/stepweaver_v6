/**
 * Deterministic carrier scheduling. Generates dates dynamically — never
 * materializes hundreds of future database rows.
 */
import {
	addCalendarDays,
	isPayday,
	isPostalHoliday,
	weekday,
	type PostalHoliday
} from './calendar';

export type ScheduleMode = 'variable' | 'fixed' | 'rotating';

/** What was planned for the day. Independent of actual attendance. */
export type ScheduledStatus = 'scheduled-work' | 'scheduled-off' | 'unknown';

/** What actually happened. Entering clock rings never clears scheduled status. */
export type AttendanceStatus =
	| 'worked'
	| 'confirmed-off'
	| 'annual-leave'
	| 'sick-leave'
	| 'other-leave'
	| 'unknown';

export type ScheduleOverride = {
	date: string;
	scheduled: 'scheduled-work' | 'scheduled-off';
	note?: string;
};

export type DayAttendance = {
	date: string;
	attendance: Exclude<AttendanceStatus, 'unknown'>;
	note?: string;
};

export type RotationLabel = {
	/** Position 0..5 in the six-week cycle. */
	index: 0 | 1 | 2 | 3 | 4 | 5;
	/** Local color name — never assumed universal. */
	color?: string;
	/** Local letter designation. */
	letter?: string;
};

export type VariableScheduleConfig = {
	mode: 'variable';
	/** Explicit scheduled-work or scheduled-off dates. Everything else is unknown. */
	overrides: ScheduleOverride[];
};

export type FixedScheduleConfig = {
	mode: 'fixed';
	/** Weekday indexes (0=Sun … 6=Sat) that are regularly non-scheduled. */
	weeklyDaysOff: number[];
	overrides: ScheduleOverride[];
};

export type RotatingScheduleConfig = {
	mode: 'rotating';
	/** A verified non-scheduled day that anchors the six-week cycle. */
	anchorNsd: string;
	/**
	 * `forward`: the next NSD is the next weekday (Mon→Tue→…→Sat→Mon).
	 * `backward`: the next NSD is the previous weekday.
	 */
	direction: 'forward' | 'backward';
	/** Optional local color/letter map for the six positions. */
	labels?: RotationLabel[];
	overrides: ScheduleOverride[];
};

export type ScheduleConfig =
	| VariableScheduleConfig
	| FixedScheduleConfig
	| RotatingScheduleConfig;

export type DayScheduleView = {
	date: string;
	scheduled: ScheduledStatus;
	attendance: AttendanceStatus;
	holiday: PostalHoliday | null;
	payday: boolean;
	/** Rotating cycle metadata when the day is an NSD. */
	rotation?: { index: number; color?: string; letter?: string };
	/** True when scheduled off but attendance is worked. */
	workedOnDayOff: boolean;
};

const ROTATION_WEEKDAYS = [1, 2, 3, 4, 5, 6] as const;

function overrideMap(overrides: readonly ScheduleOverride[]): Map<string, ScheduleOverride> {
	return new Map(overrides.map((entry) => [entry.date, entry]));
}

function attendanceMap(rows: readonly DayAttendance[]): Map<string, DayAttendance> {
	return new Map(rows.map((entry) => [entry.date, entry]));
}

/**
 * Six-week rotating NSD: only Mon–Sat participate. Sunday is never an NSD
 * in the standard letter-carrier rotation.
 */
export function rotatingNsdWeekday(
	isoDate: string,
	anchorNsd: string,
	direction: 'forward' | 'backward'
): { isNsd: boolean; index: number } | null {
	const day = weekday(isoDate);
	const anchorDay = weekday(anchorNsd);
	if (!ROTATION_WEEKDAYS.includes(day as (typeof ROTATION_WEEKDAYS)[number])) return null;
	if (!ROTATION_WEEKDAYS.includes(anchorDay as (typeof ROTATION_WEEKDAYS)[number])) return null;

	const dayMs = 86_400_000;
	const deltaDays = Math.round(
		(Date.parse(`${isoDate}T00:00:00Z`) - Date.parse(`${anchorNsd}T00:00:00Z`)) / dayMs
	);
	const weeks = Math.floor(deltaDays / 7);
	const weekdayIndex = ROTATION_WEEKDAYS.indexOf(day as (typeof ROTATION_WEEKDAYS)[number]);
	const anchorIndex = ROTATION_WEEKDAYS.indexOf(anchorDay as (typeof ROTATION_WEEKDAYS)[number]);

	let expectedIndex: number;
	if (direction === 'forward') {
		expectedIndex = ((anchorIndex + weeks) % 6 + 6) % 6;
	} else {
		expectedIndex = ((anchorIndex - weeks) % 6 + 6) % 6;
	}
	return { isNsd: weekdayIndex === expectedIndex, index: expectedIndex };
}

/**
 * Next NSD after a known NSD. Pass the same anchor used for the schedule so
 * the Saturday→Monday wrap stays on the six-week cycle.
 */
export function nextRotatingNsd(
	fromNsd: string,
	direction: 'forward' | 'backward',
	anchorNsd: string = fromNsd
): string {
	if (!rotatingNsdWeekday(fromNsd, anchorNsd, direction)?.isNsd) {
		throw new Error('fromNsd is not a non-scheduled day on this rotation');
	}
	for (let offset = 1; offset <= 16; offset += 1) {
		const candidate = addCalendarDays(fromNsd, offset);
		if (rotatingNsdWeekday(candidate, anchorNsd, direction)?.isNsd) return candidate;
	}
	throw new Error('Could not locate next rotating NSD');
}

function scheduledFromConfig(isoDate: string, config: ScheduleConfig): {
	scheduled: ScheduledStatus;
	rotation?: DayScheduleView['rotation'];
} {
	const overrides = overrideMap(config.overrides);
	const hit = overrides.get(isoDate);
	if (hit) return { scheduled: hit.scheduled };

	if (config.mode === 'variable') {
		return { scheduled: 'unknown' };
	}

	if (config.mode === 'fixed') {
		const off = config.weeklyDaysOff.includes(weekday(isoDate));
		return { scheduled: off ? 'scheduled-off' : 'scheduled-work' };
	}

	const rotation = rotatingNsdWeekday(isoDate, config.anchorNsd, config.direction);
	if (!rotation) return { scheduled: 'scheduled-work' };
	if (!rotation.isNsd) return { scheduled: 'scheduled-work' };
	const label = config.labels?.find((entry) => entry.index === rotation.index);
	return {
		scheduled: 'scheduled-off',
		rotation: {
			index: rotation.index,
			color: label?.color,
			letter: label?.letter
		}
	};
}

/**
 * Resolve planned vs actual for one calendar date.
 * A blank historical date stays attendance unknown — never auto confirmed-off.
 * A scheduled day off does not imply zero hours until attendance is confirmed.
 */
export function resolveDay(
	isoDate: string,
	config: ScheduleConfig,
	attendanceRows: readonly DayAttendance[] = [],
	options: { verifiedPaydays?: readonly string[] } = {}
): DayScheduleView {
	const planned = scheduledFromConfig(isoDate, config);
	const attendance = attendanceMap(attendanceRows).get(isoDate)?.attendance ?? 'unknown';
	return {
		date: isoDate,
		scheduled: planned.scheduled,
		attendance,
		holiday: isPostalHoliday(isoDate),
		payday: isPayday(isoDate, options.verifiedPaydays),
		rotation: planned.rotation,
		workedOnDayOff: planned.scheduled === 'scheduled-off' && attendance === 'worked'
	};
}

export function resolveRange(
	start: string,
	end: string,
	config: ScheduleConfig,
	attendanceRows: readonly DayAttendance[] = [],
	options: { verifiedPaydays?: readonly string[] } = {}
): DayScheduleView[] {
	const days: DayScheduleView[] = [];
	let cursor = start;
	while (cursor <= end) {
		days.push(resolveDay(cursor, config, attendanceRows, options));
		cursor = addCalendarDays(cursor, 1);
	}
	return days;
}

export function defaultVariableSchedule(): VariableScheduleConfig {
	return { mode: 'variable', overrides: [] };
}

export function upsertOverride(
	config: ScheduleConfig,
	override: ScheduleOverride
): ScheduleConfig {
	const rest = config.overrides.filter((entry) => entry.date !== override.date);
	return { ...config, overrides: [...rest, override].sort((a, b) => a.date.localeCompare(b.date)) };
}

export function removeOverride(config: ScheduleConfig, date: string): ScheduleConfig {
	return {
		...config,
		overrides: config.overrides.filter((entry) => entry.date !== date)
	};
}

export function upsertAttendance(
	rows: readonly DayAttendance[],
	entry: DayAttendance
): DayAttendance[] {
	return [...rows.filter((row) => row.date !== entry.date), entry].sort((a, b) =>
		a.date.localeCompare(b.date)
	);
}
