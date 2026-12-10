/**
 * Serializable CarrierCycle private state. Pure JSON — no Notion schema writes.
 */
import {
	activityEntryFromUnknown,
	discrepancyFromUnknown,
	emptyReportProfile,
	reportProfileFromUnknown,
	type ActivityEntry,
	type ReportProfile,
	type TimekeepingDiscrepancy
} from '$lib/payroll/documentation';
import type { HoldDownRequest, HoldDownTerminology } from './holddown';
import { defaultVariableSchedule, type DayAttendance, type ScheduleConfig } from './schedule';

export type CarrierCycleState = {
	version: 1;
	terminology: HoldDownTerminology;
	schedule: ScheduleConfig;
	attendance: DayAttendance[];
	holdDowns: HoldDownRequest[];
	verifiedPaydays: string[];
	/** Optional timestamped notes. Freeform tour notes stay on the Carrier's Log. */
	activityLog: ActivityEntry[];
	discrepancies: TimekeepingDiscrepancy[];
	reportProfile: ReportProfile;
};

export function emptyCarrierCycleState(): CarrierCycleState {
	return {
		version: 1,
		terminology: 'lockdown',
		schedule: defaultVariableSchedule(),
		attendance: [],
		holdDowns: [],
		verifiedPaydays: [],
		activityLog: [],
		discrepancies: [],
		reportProfile: emptyReportProfile()
	};
}

export function parseCarrierCycleState(raw: string): CarrierCycleState | null {
	try {
		const body = JSON.parse(raw) as unknown;
		if (!body || typeof body !== 'object') return null;
		const record = body as Record<string, unknown>;
		if (record.version !== 1) return null;
		const terminology = record.terminology;
		if (terminology !== 'lockdown' && terminology !== 'hold-down' && terminology !== 'opt') {
			return null;
		}
		if (!record.schedule || typeof record.schedule !== 'object') return null;
		if (!Array.isArray(record.attendance) || !Array.isArray(record.holdDowns)) return null;
		const verifiedPaydays = Array.isArray(record.verifiedPaydays)
			? record.verifiedPaydays.filter((day): day is string => typeof day === 'string')
			: [];
		const activityLog = parseList(record.activityLog, activityEntryFromUnknown);
		const discrepancies = parseList(record.discrepancies, discrepancyFromUnknown);
		if (!activityLog || !discrepancies) return null;
		const reportProfile =
			record.reportProfile === undefined
				? emptyReportProfile()
				: reportProfileFromUnknown(record.reportProfile);
		if (!reportProfile) return null;
		return {
			version: 1,
			terminology,
			schedule: record.schedule as ScheduleConfig,
			attendance: record.attendance as DayAttendance[],
			holdDowns: record.holdDowns as HoldDownRequest[],
			verifiedPaydays,
			activityLog,
			discrepancies,
			reportProfile
		};
	} catch {
		return null;
	}
}

export function serializeCarrierCycleState(state: CarrierCycleState): string {
	return JSON.stringify(state);
}

/** Synthetic private state for fixture / e2e runs. No personal data. */
export function fixtureCarrierCycleState(): CarrierCycleState {
	return {
		version: 1,
		terminology: 'lockdown',
		schedule: {
			mode: 'variable',
			overrides: [
				{ date: '2026-11-28', scheduled: 'scheduled-work' },
				{ date: '2026-11-29', scheduled: 'scheduled-work' },
				{ date: '2026-11-30', scheduled: 'scheduled-off' },
				{ date: '2026-12-01', scheduled: 'scheduled-work' },
				{ date: '2026-12-02', scheduled: 'scheduled-work' },
				{ date: '2026-12-03', scheduled: 'scheduled-work' },
				{ date: '2026-12-04', scheduled: 'scheduled-work' },
				{ date: '2026-12-05', scheduled: 'scheduled-work' }
			]
		},
		attendance: [
			{ date: '2026-11-30', attendance: 'confirmed-off' },
			{ date: '2026-11-28', attendance: 'worked' },
			{ date: '2026-11-29', attendance: 'worked' }
		],
		holdDowns: [
			{
				id: 'fixture-lock-1',
				label: 'Route 12',
				submittedOn: '2026-11-01',
				requestedStart: '2026-11-15',
				expectedEnd: '2026-12-26',
				confirmedStart: '2026-11-15',
				confirmedEnd: null,
				status: 'awarded',
				notes: null
			},
			{
				id: 'fixture-lock-2',
				label: 'Route 44',
				submittedOn: '2026-11-20',
				requestedStart: '2026-12-13',
				expectedEnd: '2026-02-07',
				confirmedStart: null,
				confirmedEnd: null,
				status: 'pending',
				notes: null
			}
		],
		verifiedPaydays: ['2026-12-05'],
		activityLog: [],
		discrepancies: [],
		reportProfile: emptyReportProfile()
	};
}

function parseList<T>(value: unknown, parse: (item: unknown) => T | null): T[] | null {
	if (value === undefined) return [];
	if (!Array.isArray(value)) return null;
	const items: T[] = [];
	for (const item of value) {
		const parsed = parse(item);
		if (!parsed) return null;
		items.push(parsed);
	}
	return items;
}
