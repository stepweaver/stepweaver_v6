/**
 * Weekly cumulative-hours progress for the virtual timecard.
 * Thresholds (40 / 56 / 60) are presentation markers for the week's
 * cumulative total — not a substitute for daily overtime classifications.
 */

export const WEEKLY_SCALE_UNITS = 6000;
export const THRESHOLD_40_UNITS = 4000;
export const THRESHOLD_56_UNITS = 5600;
export const THRESHOLD_60_UNITS = 6000;

export type WeeklyProgressZone = 'straight' | 'overtime' | 'penalty' | 'over-60';

export type WeeklyProgressSegmentId = '0-40' | '40-56' | '56-60';

export type WeeklyProgressSegment = {
	id: WeeklyProgressSegmentId;
	zone: Exclude<WeeklyProgressZone, 'over-60'>;
	/** Share of the fixed 0–60 hour track. */
	trackPercent: number;
	/** 0–100 fill within this segment. */
	filledPercent: number;
	startUnits: number;
	endUnits: number;
	label: string;
};

export type WeeklyProgressModel = {
	progressUnits: number;
	/** Hours string with two decimal places. */
	hours: string;
	/** Marker position on the 0–60 track (capped at 100). */
	positionPercent: number;
	overScale: boolean;
	overflowUnits: number;
	overflowHours: string;
	zone: WeeklyProgressZone;
	/** Short label for the current weekly-hours zone. */
	zoneLabel: string;
	segments: WeeklyProgressSegment[];
};

const SEGMENTS: Omit<WeeklyProgressSegment, 'filledPercent'>[] = [
	{
		id: '0-40',
		zone: 'straight',
		startUnits: 0,
		endUnits: THRESHOLD_40_UNITS,
		trackPercent: (THRESHOLD_40_UNITS / WEEKLY_SCALE_UNITS) * 100,
		label: '0–40'
	},
	{
		id: '40-56',
		zone: 'overtime',
		startUnits: THRESHOLD_40_UNITS,
		endUnits: THRESHOLD_56_UNITS,
		trackPercent: ((THRESHOLD_56_UNITS - THRESHOLD_40_UNITS) / WEEKLY_SCALE_UNITS) * 100,
		label: '40–56'
	},
	{
		id: '56-60',
		zone: 'penalty',
		startUnits: THRESHOLD_56_UNITS,
		endUnits: THRESHOLD_60_UNITS,
		trackPercent: ((THRESHOLD_60_UNITS - THRESHOLD_56_UNITS) / WEEKLY_SCALE_UNITS) * 100,
		label: '56–60'
	}
];

/** Format hundredths-of-an-hour units as H.HH. */
export function formatHourUnits(units: number): string {
	const negative = units < 0;
	const absolute = Math.abs(Math.round(units));
	const hours = Math.floor(absolute / 100);
	const hundredths = String(absolute % 100).padStart(2, '0');
	return `${negative ? '-' : ''}${hours}.${hundredths}`;
}

function segmentFill(progressUnits: number, startUnits: number, endUnits: number): number {
	if (progressUnits <= startUnits) return 0;
	if (progressUnits >= endUnits) return 100;
	const span = endUnits - startUnits;
	if (span <= 0) return 100;
	return ((progressUnits - startUnits) / span) * 100;
}

export function weeklyProgressZone(progressUnits: number): WeeklyProgressZone {
	const units = Math.max(0, progressUnits);
	if (units >= THRESHOLD_60_UNITS) return 'over-60';
	if (units >= THRESHOLD_56_UNITS) return 'penalty';
	if (units >= THRESHOLD_40_UNITS) return 'overtime';
	return 'straight';
}

export function weeklyZoneLabel(zone: WeeklyProgressZone): string {
	switch (zone) {
		case 'straight':
			return 'Straight-time zone (0–40)';
		case 'overtime':
			return 'Overtime zone (40–56)';
		case 'penalty':
			return 'Penalty overtime zone (56–60)';
		case 'over-60':
			return 'Above 60-hour threshold';
	}
}

/**
 * Build the segmented weekly progress model from cumulative paid units
 * (hundredths of an hour). Visual fill is capped at the 60-hour track;
 * actual hours remain available for labels when the week exceeds 60.
 */
export function buildWeeklyProgress(progressUnits: number): WeeklyProgressModel {
	const units = Math.max(0, Number.isFinite(progressUnits) ? progressUnits : 0);
	const capped = Math.min(units, WEEKLY_SCALE_UNITS);
	const overScale = units > WEEKLY_SCALE_UNITS;
	const overflowUnits = overScale ? units - WEEKLY_SCALE_UNITS : 0;
	const zone = weeklyProgressZone(units);

	return {
		progressUnits: units,
		hours: formatHourUnits(units),
		positionPercent: (capped / WEEKLY_SCALE_UNITS) * 100,
		overScale,
		overflowUnits,
		overflowHours: formatHourUnits(overflowUnits),
		zone,
		zoneLabel: weeklyZoneLabel(zone),
		segments: SEGMENTS.map((segment) => ({
			...segment,
			filledPercent: segmentFill(units, segment.startUnits, segment.endUnits)
		}))
	};
}

export type PayClassKind = 'straight' | 'overtime' | 'penalty' | 'extended';

const PAY_CLASS_ORDER: PayClassKind[] = ['straight', 'overtime', 'penalty', 'extended'];

const PAY_CLASS_LABEL: Record<PayClassKind, string> = {
	straight: 'Straight time',
	overtime: 'Overtime',
	penalty: 'Penalty overtime',
	extended: 'Past 12 or 60'
};

/** Stable metric rows for the weekly pay breakdown (always three primary classes). */
export function payClassMetrics(
	totals: readonly { label: string; hours: string }[]
): { kind: PayClassKind; label: string; hours: string }[] {
	const byLabel = new Map(totals.map((row) => [row.label, row.hours]));
	return [
		{
			kind: 'straight',
			label: PAY_CLASS_LABEL.straight,
			hours: byLabel.get('Straight') ?? '0.00'
		},
		{
			kind: 'overtime',
			label: PAY_CLASS_LABEL.overtime,
			hours: byLabel.get('Overtime') ?? '0.00'
		},
		{
			kind: 'penalty',
			label: PAY_CLASS_LABEL.penalty,
			hours: byLabel.get('Penalty') ?? '0.00'
		}
	];
}

/** Extra compensation lines kept out of the primary three metrics. */
export function secondaryPayTotals(
	totals: readonly { label: string; hours: string }[]
): { label: string; hours: string }[] {
	const primary = new Set(['Straight', 'Overtime', 'Penalty']);
	return totals.filter((row) => !primary.has(row.label));
}

/** Unique earned pay classes for a day, in display order (mixed days keep every class). */
export function dayPayClasses(
	timeline: readonly { kind: string }[]
): { kind: PayClassKind; label: string }[] {
	const seen = new Set<PayClassKind>();
	for (const segment of timeline) {
		if (
			segment.kind === 'straight' ||
			segment.kind === 'overtime' ||
			segment.kind === 'penalty' ||
			segment.kind === 'extended'
		) {
			seen.add(segment.kind);
		}
	}
	return PAY_CLASS_ORDER.filter((kind) => seen.has(kind)).map((kind) => ({
		kind,
		label: PAY_CLASS_LABEL[kind]
	}));
}
