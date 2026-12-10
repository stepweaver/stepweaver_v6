import { describe, expect, it } from 'vitest';
import { discrepancyDifference } from '$lib/payroll/documentation';
import { emptyCarrierCycleState, parseCarrierCycleState } from './state';
import {
	applyActivityEntry,
	applyActivityRemoval,
	applyDiscrepancy,
	applyReportProfile
} from './report-log';

describe('shift documentation state', () => {
	it('reads older workspace files that have no activity log', () => {
		const parsed = parseCarrierCycleState(
			JSON.stringify({
				version: 1,
				terminology: 'lockdown',
				schedule: { mode: 'variable', overrides: [] },
				attendance: [],
				holdDowns: []
			})
		);
		expect(parsed?.activityLog).toEqual([]);
		expect(parsed?.discrepancies).toEqual([]);
		expect(parsed?.reportProfile).toEqual({ displayName: '', position: '', station: '' });
	});

	it('rejects a corrupt activity entry instead of keeping part of it', () => {
		const state = emptyCarrierCycleState();
		expect(
			parseCarrierCycleState(JSON.stringify({ ...state, activityLog: [{ id: 'nope', body: 'x' }] }))
		).toBeNull();
	});

	it('adds, edits, and removes a timestamped note without requiring a category', () => {
		const createdAt = new Date('2026-11-16T18:00:00.000Z');
		const added = applyActivityEntry(
			emptyCarrierCycleState(),
			{
				id: '',
				shiftDate: '2026-11-16',
				category: '',
				body: 'Truck was late.',
				eventTime: '09:05',
				includeInReport: true,
				supervisorName: ''
			},
			createdAt
		);
		if ('error' in added) throw new Error(added.error);
		expect(added.activityLog).toHaveLength(1);
		const entry = added.activityLog[0];
		expect(entry?.category).toBeNull();
		expect(entry?.eventAt).toBe('2026-11-16T09:05');
		expect(entry?.createdAt).toBe('2026-11-16T18:00:00.000Z');
		const edited = applyActivityEntry(
			added,
			{
				id: entry!.id,
				shiftDate: '2026-11-16',
				category: 'delay',
				body: 'Truck was late at the dock.',
				eventTime: '09:05',
				includeInReport: false,
				supervisorName: 'Sam'
			},
			new Date('2026-11-17T12:00:00.000Z')
		);
		if ('error' in edited) throw new Error(edited.error);
		expect(edited.activityLog[0]?.createdAt).toBe('2026-11-16T18:00:00.000Z');
		expect(edited.activityLog[0]?.eventAt).toBe('2026-11-16T09:05');
		expect(edited.activityLog[0]?.includeInReport).toBe(false);
		const removed = applyActivityRemoval(edited, entry!.id);
		if ('error' in removed) throw new Error(removed.error);
		expect(removed.activityLog).toEqual([]);
	});

	it('stores a discrepancy without treating a blank official total as zero', () => {
		const saved = applyDiscrepancy(emptyCarrierCycleState(), {
			id: '',
			shiftDate: '2026-11-16',
			personalHours: '8.50',
			officialHours: '',
			observedOn: '2026-11-18',
			description: 'Posted hours were missing.',
			requestedCorrection: '',
			status: 'correction-requested',
			includeInReport: true,
			supervisorName: ''
		});
		if ('error' in saved) throw new Error(saved.error);
		expect(saved.discrepancies[0]?.personalUnits).toBe(850);
		expect(saved.discrepancies[0]?.officialUnits).toBeNull();
		expect(discrepancyDifference(850, saved.discrepancies[0]?.officialUnits ?? null)).toBeNull();
		expect(saved.discrepancies[0]?.status).toBe('correction-requested');
		const profile = applyReportProfile(saved, {
			displayName: 'Alex Carrier',
			position: 'City Carrier',
			station: 'Main Office'
		});
		if ('error' in profile) throw new Error(profile.error);
		expect(profile.reportProfile.station).toBe('Main Office');
	});
});
