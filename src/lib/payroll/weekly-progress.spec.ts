import { describe, expect, it } from 'vitest';
import {
	buildWeeklyProgress,
	dayPayClasses,
	formatHourUnits,
	payClassMetrics,
	secondaryPayTotals,
	THRESHOLD_40_UNITS,
	THRESHOLD_56_UNITS,
	THRESHOLD_60_UNITS
} from './weekly-progress';

describe('weekly progress presentation', () => {
	it('formats hour units to two decimals', () => {
		expect(formatHourUnits(0)).toBe('0.00');
		expect(formatHourUnits(3999)).toBe('39.99');
		expect(formatHourUnits(4784)).toBe('47.84');
	});

	it('keeps a zero-hour week in the straight-time zone with muted segments', () => {
		const model = buildWeeklyProgress(0);
		expect(model.hours).toBe('0.00');
		expect(model.zone).toBe('straight');
		expect(model.zoneLabel).toMatch(/Straight-time/i);
		expect(model.positionPercent).toBe(0);
		expect(model.overScale).toBe(false);
		expect(model.segments.every((segment) => segment.filledPercent === 0)).toBe(true);
	});

	it('stays in the straight-time zone at 39.99 hours', () => {
		const model = buildWeeklyProgress(3999);
		expect(model.hours).toBe('39.99');
		expect(model.zone).toBe('straight');
		expect(model.segments[0]?.filledPercent).toBeCloseTo((3999 / THRESHOLD_40_UNITS) * 100, 5);
		expect(model.segments[1]?.filledPercent).toBe(0);
		expect(model.segments[2]?.filledPercent).toBe(0);
	});

	it('enters the overtime zone exactly at 40.00 hours', () => {
		const model = buildWeeklyProgress(THRESHOLD_40_UNITS);
		expect(model.hours).toBe('40.00');
		expect(model.zone).toBe('overtime');
		expect(model.zoneLabel).toMatch(/Overtime zone/i);
		expect(model.segments[0]?.filledPercent).toBe(100);
		expect(model.segments[1]?.filledPercent).toBe(0);
		expect(model.positionPercent).toBeCloseTo((40 / 60) * 100, 5);
	});

	it('fills straight and part of overtime at 47.84 hours', () => {
		const model = buildWeeklyProgress(4784);
		expect(model.hours).toBe('47.84');
		expect(model.zone).toBe('overtime');
		expect(model.segments[0]?.filledPercent).toBe(100);
		expect(model.segments[1]?.filledPercent).toBeCloseTo(
			((4784 - THRESHOLD_40_UNITS) / (THRESHOLD_56_UNITS - THRESHOLD_40_UNITS)) * 100,
			5
		);
		expect(model.segments[2]?.filledPercent).toBe(0);
		expect(model.positionPercent).toBeCloseTo((47.84 / 60) * 100, 5);
	});

	it('enters the penalty overtime zone at 56.00 hours', () => {
		const model = buildWeeklyProgress(THRESHOLD_56_UNITS);
		expect(model.hours).toBe('56.00');
		expect(model.zone).toBe('penalty');
		expect(model.zoneLabel).toMatch(/Penalty overtime/i);
		expect(model.segments[0]?.filledPercent).toBe(100);
		expect(model.segments[1]?.filledPercent).toBe(100);
		expect(model.segments[2]?.filledPercent).toBe(0);
	});

	it('reaches the 60-hour threshold without overflowing the track', () => {
		const model = buildWeeklyProgress(THRESHOLD_60_UNITS);
		expect(model.hours).toBe('60.00');
		expect(model.zone).toBe('over-60');
		expect(model.zoneLabel).toMatch(/Above 60/i);
		expect(model.positionPercent).toBe(100);
		expect(model.overScale).toBe(false);
		expect(model.segments.every((segment) => segment.filledPercent === 100)).toBe(true);
	});

	it('caps the track past 60 hours while preserving the cumulative total', () => {
		const model = buildWeeklyProgress(6543);
		expect(model.hours).toBe('65.43');
		expect(model.zone).toBe('over-60');
		expect(model.overScale).toBe(true);
		expect(model.overflowHours).toBe('5.43');
		expect(model.positionPercent).toBe(100);
		expect(model.segments.every((segment) => segment.filledPercent === 100)).toBe(true);
	});
});

describe('pay class presentation helpers', () => {
	it('always exposes the three primary metrics and keeps premiums secondary', () => {
		const totals = [
			{ label: 'Straight', hours: '40.00' },
			{ label: 'Overtime', hours: '7.84' },
			{ label: 'Penalty', hours: '2.00' },
			{ label: 'Sunday premium', hours: '5.00' },
			{ label: 'Night differential', hours: '1.50' },
			{ label: 'Past 12 or 60', hours: '0.50' }
		];
		expect(payClassMetrics(totals)).toEqual([
			{ kind: 'straight', label: 'Straight time', hours: '40.00' },
			{ kind: 'overtime', label: 'Overtime', hours: '7.84' },
			{ kind: 'penalty', label: 'Penalty overtime', hours: '2.00' }
		]);
		expect(secondaryPayTotals(totals)).toEqual([
			{ label: 'Sunday premium', hours: '5.00' },
			{ label: 'Night differential', hours: '1.50' },
			{ label: 'Past 12 or 60', hours: '0.50' }
		]);
	});

	it('defaults missing primary classes to 0.00', () => {
		expect(payClassMetrics([])).toEqual([
			{ kind: 'straight', label: 'Straight time', hours: '0.00' },
			{ kind: 'overtime', label: 'Overtime', hours: '0.00' },
			{ kind: 'penalty', label: 'Penalty overtime', hours: '0.00' }
		]);
	});

	it('lists mixed daily pay classifications without collapsing to the highest rate', () => {
		expect(
			dayPayClasses([
				{ kind: 'straight' },
				{ kind: 'overtime' },
				{ kind: 'penalty' },
				{ kind: 'straight' }
			])
		).toEqual([
			{ kind: 'straight', label: 'Straight time' },
			{ kind: 'overtime', label: 'Overtime' },
			{ kind: 'penalty', label: 'Penalty overtime' }
		]);
	});
});
