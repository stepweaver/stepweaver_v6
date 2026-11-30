import { describe, expect, it } from 'vitest';
import { isPostalHoliday, postalHolidays } from './calendar';
import {
	defaultVariableSchedule,
	nextRotatingNsd,
	resolveDay,
	resolveRange,
	rotatingNsdWeekday,
	upsertAttendance,
	upsertOverride,
	type FixedScheduleConfig,
	type RotatingScheduleConfig,
	type VariableScheduleConfig
} from './schedule';

describe('variable schedule', () => {
	it('leaves future dates unknown until recorded', () => {
		const config = defaultVariableSchedule();
		const day = resolveDay('2026-04-15', config);
		expect(day.scheduled).toBe('unknown');
		expect(day.attendance).toBe('unknown');
	});

	it('records individual scheduled work and off days', () => {
		let config: VariableScheduleConfig = defaultVariableSchedule();
		config = upsertOverride(config, {
			date: '2026-04-15',
			scheduled: 'scheduled-work'
		}) as VariableScheduleConfig;
		config = upsertOverride(config, {
			date: '2026-04-16',
			scheduled: 'scheduled-off'
		}) as VariableScheduleConfig;
		expect(resolveDay('2026-04-15', config).scheduled).toBe('scheduled-work');
		expect(resolveDay('2026-04-16', config).scheduled).toBe('scheduled-off');
		expect(resolveDay('2026-04-17', config).scheduled).toBe('unknown');
	});
});

describe('fixed schedule', () => {
	const config: FixedScheduleConfig = {
		mode: 'fixed',
		weeklyDaysOff: [0, 6],
		overrides: []
	};

	it('generates recurring weekly days off', () => {
		expect(resolveDay('2026-04-11', config).scheduled).toBe('scheduled-off');
		expect(resolveDay('2026-04-12', config).scheduled).toBe('scheduled-off');
		expect(resolveDay('2026-04-13', config).scheduled).toBe('scheduled-work');
		expect(resolveDay('2026-04-18', config).scheduled).toBe('scheduled-off');
	});

	it('allows individual overrides', () => {
		const withOverride = upsertOverride(config, {
			date: '2026-04-13',
			scheduled: 'scheduled-off'
		});
		expect(resolveDay('2026-04-13', withOverride).scheduled).toBe('scheduled-off');
		expect(resolveDay('2026-04-14', withOverride).scheduled).toBe('scheduled-work');
	});
});

describe('six-week rotating NSD', () => {
	/** Anchor: Monday 2026-03-02 is NSD position 0. */
	const forward: RotatingScheduleConfig = {
		mode: 'rotating',
		anchorNsd: '2026-03-02',
		direction: 'forward',
		labels: [
			{ index: 0, color: 'Blue', letter: 'A' },
			{ index: 1, color: 'Green', letter: 'B' },
			{ index: 2, color: 'Brown', letter: 'C' },
			{ index: 3, color: 'Yellow', letter: 'D' },
			{ index: 4, color: 'Orange', letter: 'E' },
			{ index: 5, color: 'Red', letter: 'F' }
		],
		overrides: []
	};

	it('rotates forward through Mon–Sat', () => {
		const anchor = '2026-03-02';
		expect(nextRotatingNsd('2026-03-02', 'forward', anchor)).toBe('2026-03-10');
		expect(nextRotatingNsd('2026-03-10', 'forward', anchor)).toBe('2026-03-18');
		expect(nextRotatingNsd('2026-03-18', 'forward', anchor)).toBe('2026-03-26');
		expect(nextRotatingNsd('2026-03-26', 'forward', anchor)).toBe('2026-04-03');
		expect(nextRotatingNsd('2026-04-03', 'forward', anchor)).toBe('2026-04-11');
		/** Saturday wraps to Monday two calendar days later. */
		expect(nextRotatingNsd('2026-04-11', 'forward', anchor)).toBe('2026-04-13');
	});

	it('marks only the expected weekday as NSD each week', () => {
		expect(rotatingNsdWeekday('2026-03-02', '2026-03-02', 'forward')).toEqual({
			isNsd: true,
			index: 0
		});
		expect(rotatingNsdWeekday('2026-03-03', '2026-03-02', 'forward')?.isNsd).toBe(false);
		expect(rotatingNsdWeekday('2026-03-10', '2026-03-02', 'forward')).toEqual({
			isNsd: true,
			index: 1
		});
		expect(resolveDay('2026-03-02', forward).scheduled).toBe('scheduled-off');
		expect(resolveDay('2026-03-02', forward).rotation).toMatchObject({
			index: 0,
			color: 'Blue',
			letter: 'A'
		});
		expect(resolveDay('2026-03-03', forward).scheduled).toBe('scheduled-work');
	});

	it('supports backward rotation direction', () => {
		const anchor = '2026-03-02';
		expect(nextRotatingNsd('2026-03-02', 'backward', anchor)).toBe('2026-03-14');
		const backward: RotatingScheduleConfig = {
			...forward,
			direction: 'backward'
		};
		expect(resolveDay('2026-03-14', backward).scheduled).toBe('scheduled-off');
		expect(resolveDay('2026-03-10', backward).scheduled).toBe('scheduled-work');
	});

	it('allows an individual override on a rotating day', () => {
		const overridden = upsertOverride(forward, {
			date: '2026-03-02',
			scheduled: 'scheduled-work'
		});
		expect(resolveDay('2026-03-02', overridden).scheduled).toBe('scheduled-work');
	});
});

describe('scheduled vs actual attendance', () => {
	it('preserves scheduled off when the carrier works that day', () => {
		const config = upsertOverride(defaultVariableSchedule(), {
			date: '2026-04-16',
			scheduled: 'scheduled-off'
		});
		const attendance = upsertAttendance([], {
			date: '2026-04-16',
			attendance: 'worked'
		});
		const day = resolveDay('2026-04-16', config, attendance);
		expect(day.scheduled).toBe('scheduled-off');
		expect(day.attendance).toBe('worked');
		expect(day.workedOnDayOff).toBe(true);
	});

	it('does not treat blank history as confirmed off', () => {
		const day = resolveDay('2026-01-05', defaultVariableSchedule());
		expect(day.attendance).toBe('unknown');
		expect(day.scheduled).toBe('unknown');
	});

	it('records a confirmed day off without inventing hours', () => {
		const attendance = upsertAttendance([], {
			date: '2026-04-17',
			attendance: 'confirmed-off'
		});
		const day = resolveDay('2026-04-17', defaultVariableSchedule(), attendance);
		expect(day.attendance).toBe('confirmed-off');
	});

	it('supports basic leave classifications', () => {
		for (const kind of ['annual-leave', 'sick-leave', 'other-leave'] as const) {
			const attendance = upsertAttendance([], { date: '2026-05-01', attendance: kind });
			expect(resolveDay('2026-05-01', defaultVariableSchedule(), attendance).attendance).toBe(kind);
		}
	});
});

describe('postal calendar markers', () => {
	it('flags Christmas and Thanksgiving', () => {
		expect(isPostalHoliday('2026-12-25')?.name).toBe('Christmas Day');
		expect(postalHolidays(2026).some((holiday) => holiday.name === 'Thanksgiving Day')).toBe(true);
	});

	it('resolves a range without pre-creating hundreds of rows', () => {
		const days = resolveRange('2026-03-01', '2026-03-14', {
			mode: 'fixed',
			weeklyDaysOff: [0],
			overrides: []
		});
		expect(days).toHaveLength(14);
		expect(days.filter((day) => day.scheduled === 'scheduled-off')).toHaveLength(2);
	});
});
