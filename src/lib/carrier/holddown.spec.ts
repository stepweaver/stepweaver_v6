import { describe, expect, it } from 'vitest';
import {
	awardHoldDown,
	createHoldDownRequest,
	deriveAssignmentStatus,
	endHoldDown,
	extendHoldDown,
	holdDownReminders,
	isActiveOn,
	markNotAwarded,
	terminologyLabel,
	withdrawHoldDown,
	type HoldDownRequest
} from './holddown';

function pending(overrides: Partial<HoldDownRequest> = {}): HoldDownRequest {
	return {
		...createHoldDownRequest({
			id: 'hd-1',
			label: 'Route 12',
			submittedOn: '2026-03-01',
			requestedStart: '2026-03-15',
			expectedEnd: '2026-05-15'
		}),
		...overrides
	};
}

describe('hold-down lifecycle', () => {
	it('stays pending until explicitly awarded', () => {
		const request = pending();
		expect(request.status).toBe('pending');
		expect(isActiveOn(request, '2026-03-15')).toBe(false);
		expect(deriveAssignmentStatus('2026-03-15', [request]).status).toBe('PENDING');
		expect(deriveAssignmentStatus('2026-03-10', [request]).status).toBe('FREE AGENT');
	});

	it('does not auto-award when the requested start arrives', () => {
		const request = pending({ requestedStart: '2026-03-01' });
		expect(deriveAssignmentStatus('2026-03-01', [request]).status).toBe('PENDING');
		expect(isActiveOn(request, '2026-03-01')).toBe(false);
	});

	it('locks down only after an award with a confirmed start', () => {
		const awarded = awardHoldDown(pending(), '2026-03-15', null);
		expect(awarded.status).toBe('awarded');
		expect(deriveAssignmentStatus('2026-03-20', [awarded]).status).toBe('LOCKED DOWN');
		expect(terminologyLabel('LOCKED DOWN', 'lockdown')).toBe('LOCKED DOWN');
	});

	it('preserves unsuccessful and withdrawn requests in history', () => {
		const lost = markNotAwarded(pending({ id: 'hd-lost' }));
		const withdrawn = withdrawHoldDown(pending({ id: 'hd-out' }));
		expect(lost.status).toBe('not-awarded');
		expect(withdrawn.status).toBe('withdrawn');
		expect(deriveAssignmentStatus('2026-03-20', [lost, withdrawn]).status).toBe('FREE AGENT');
	});

	it('allows overlapping pending and awarded requests', () => {
		const awarded = awardHoldDown(pending({ id: 'hd-a', label: 'Route 12' }), '2026-03-15');
		const pendingOther = pending({
			id: 'hd-b',
			label: 'Route 44',
			requestedStart: '2026-04-01',
			expectedEnd: '2026-06-01'
		});
		const view = deriveAssignmentStatus('2026-04-10', [awarded, pendingOther]);
		expect(view.status).toBe('LOCKED DOWN');
		expect(view.active?.id).toBe('hd-a');
		expect(view.pending.map((row) => row.id)).toEqual(['hd-b']);
	});

	it('flags conflicting confirmed assignments', () => {
		const first = awardHoldDown(pending({ id: 'hd-a' }), '2026-03-15', '2026-06-01');
		const second = awardHoldDown(
			pending({ id: 'hd-b', label: 'Route 44', requestedStart: '2026-04-01' }),
			'2026-04-01',
			'2026-05-01'
		);
		const view = deriveAssignmentStatus('2026-04-10', [first, second]);
		expect(view.conflicts).toHaveLength(2);
		expect(view.status).toBe('LOCKED DOWN');
	});

	it('keeps an open-ended award active until explicitly ended', () => {
		const open = awardHoldDown(pending(), '2026-03-15', null);
		expect(isActiveOn(open, '2026-12-01')).toBe(true);
		const ended = endHoldDown(open, '2026-05-15');
		expect(ended.status).toBe('ended');
		expect(isActiveOn(ended, '2026-05-15')).toBe(true);
		expect(isActiveOn(ended, '2026-05-16')).toBe(false);
	});

	it('does not end an assignment at the expected end date alone', () => {
		const awarded = awardHoldDown(pending(), '2026-03-15', null);
		expect(awarded.expectedEnd).toBe('2026-05-15');
		expect(isActiveOn(awarded, '2026-05-20')).toBe(true);
	});

	it('supports extensions after an expected end', () => {
		const awarded = awardHoldDown(pending(), '2026-03-15', null);
		const extended = extendHoldDown(awarded, '2026-07-01');
		expect(extended.status).toBe('awarded');
		expect(extended.confirmedEnd).toBe('2026-07-01');
		expect(isActiveOn(extended, '2026-06-15')).toBe(true);
		expect(isActiveOn(extended, '2026-07-02')).toBe(false);
	});

	it('spans service weeks and pay periods while awarded', () => {
		const awarded = awardHoldDown(
			pending({ requestedStart: '2026-03-14', expectedEnd: '2026-04-10' }),
			'2026-03-14',
			'2026-04-10'
		);
		expect(deriveAssignmentStatus('2026-03-14', [awarded]).status).toBe('LOCKED DOWN');
		expect(deriveAssignmentStatus('2026-03-28', [awarded]).status).toBe('LOCKED DOWN');
		expect(deriveAssignmentStatus('2026-04-10', [awarded]).status).toBe('LOCKED DOWN');
		expect(deriveAssignmentStatus('2026-04-11', [awarded]).status).toBe('FREE AGENT');
	});
});

describe('hold-down reminders', () => {
	it('surfaces date-derived reminders when the app opens', () => {
		const requests: HoldDownRequest[] = [
			pending({
				id: 'hd-soon',
				label: 'Route 12',
				requestedStart: '2026-03-20',
				expectedEnd: '2026-04-20'
			}),
			awardHoldDown(
				pending({
					id: 'hd-live',
					label: 'Route 7',
					requestedStart: '2026-02-01',
					expectedEnd: '2026-03-10'
				}),
				'2026-02-01',
				null
			),
			awardHoldDown(
				pending({
					id: 'hd-next',
					label: 'Route 3',
					requestedStart: '2026-03-25',
					expectedEnd: '2026-05-01'
				}),
				'2026-03-25',
				null
			)
		];
		const reminders = holdDownReminders('2026-03-15', requests);
		expect(reminders.some((row) => row.kind === 'pending-approaching')).toBe(true);
		expect(reminders.some((row) => row.kind === 'needs-end-confirmation')).toBe(true);
		expect(reminders.some((row) => row.kind === 'upcoming-confirmed')).toBe(true);
	});

	it('flags a pending request that reached start without confirmation', () => {
		const request = pending({ requestedStart: '2026-03-01', expectedEnd: '2026-04-01' });
		const reminders = holdDownReminders('2026-03-05', [request]);
		expect(reminders.some((row) => row.kind === 'pending-start-unconfirmed')).toBe(true);
	});
});
