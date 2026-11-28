import { addCalendarDays } from '$lib/journal/mileage';
import { serviceWeekEnd, serviceWeekStart } from './clock';
import {
	earningsCents,
	parseRateTable,
	premiumCents,
	rateFor,
	roundDiv,
	straightFraction,
	type RateEntry
} from './parameters';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const WORK_CODES = new Set(['052', '053', '043']);

export type OfficialLine = {
	code: string;
	units: number | null;
	cents: number;
};

export type OfficialWeek = {
	index: 1 | 2;
	weekStart: string;
	weekEnd: string;
	lines: OfficialLine[];
	straightUnits: number;
	overtimeUnits: number;
	penaltyUnits: number;
	extendedUnits: number;
	sundayUnits: number;
	nightUnits: number;
	crossFootUnits: number;
	flsaCents: number;
	grossCents: number;
	workingUnits: number;
};

export type OfficialStatement = {
	payPeriod: number;
	year: number;
	payDate: string;
	periodStart: string;
	periodEnd: string;
	grossCents: number;
	netCents: number;
	yearToDateGrossCents: number;
	yearToDateNetCents: number;
	weeks: OfficialWeek[];
};

export type OfficialPayroll = {
	version: 1;
	classification: 'ptf-city-carrier';
	step: string;
	extendedOvertimeValidated: boolean;
	rates: RateEntry[];
	statements: OfficialStatement[];
};

export type OfficialSummary = {
	weeks: number;
	grossCents: number;
	netCents: number;
	workingUnits: number;
	straightUnits: number;
	overtimeUnits: number;
	penaltyUnits: number;
	extendedUnits: number;
	sundayUnits: number;
	nightUnits: number;
	crossFootUnits: number;
	flsaCents: number;
	annualizedGrossCents: number | null;
	rollingEightWeekAnnualCents: number | null;
};

function record(value: unknown): Record<string, unknown> | null {
	if (!value || typeof value !== 'object') return null;
	return value as Record<string, unknown>;
}

function dateText(value: unknown): string | null {
	return typeof value === 'string' && ISO_DATE.test(value) ? value : null;
}

function whole(value: unknown): number | null {
	return Number.isInteger(value) ? (value as number) : null;
}

function expectedLineCents(code: string, units: number, rate: RateEntry): number | null {
	if (rate.annualSalaryCents === undefined && code !== '052' && code !== '054' && code !== '076') {
		return null;
	}
	const annual = rate.annualSalaryCents ?? 0;
	switch (code) {
		case '052':
			return earningsCents(units, rate.hourlyCents, straightFraction());
		case '053':
			return premiumCents(units, annual, { numerator: 3, denominator: 2 });
		case '043':
			return premiumCents(units, annual, { numerator: 2, denominator: 1 });
		case '072':
			return premiumCents(units, annual, { numerator: 1, denominator: 4 });
		case '054':
			return earningsCents(units, rate.nightDifferentialCents, straightFraction());
		case '076':
			return 0;
		default:
			return null;
	}
}

function parseLines(
	value: unknown,
	weekStart: string,
	rates: readonly RateEntry[]
): OfficialLine[] | null {
	if (!Array.isArray(value)) return null;
	const rate = rateFor(weekStart, rates);
	if (!rate) return null;
	const lines: OfficialLine[] = [];
	for (const item of value) {
		const body = record(item);
		if (!body || typeof body.code !== 'string') return null;
		const cents = whole(body.cents);
		if (cents === null) return null;
		if (body.code === 'FLSA') {
			if (body.units !== null) return null;
			lines.push({ code: 'FLSA', units: null, cents });
			continue;
		}
		const units = whole(body.units);
		if (units === null || units < 0) return null;
		const expected = expectedLineCents(body.code, units, rate);
		if (expected === null || expected !== cents) return null;
		if (body.code === '076' && cents !== 0) return null;
		lines.push({ code: body.code, units, cents });
	}
	return lines;
}

function weekFromLines(index: 1 | 2, weekStart: string, lines: OfficialLine[]): OfficialWeek {
	const units = { straight: 0, overtime: 0, penalty: 0, sunday: 0, night: 0, crossFoot: 0 };
	let flsaCents = 0;
	let grossCents = 0;
	for (const line of lines) {
		grossCents += line.cents;
		if (line.code === 'FLSA') {
			flsaCents += line.cents;
			continue;
		}
		const amount = line.units ?? 0;
		if (line.code === '052') units.straight += amount;
		else if (line.code === '053') units.overtime += amount;
		else if (line.code === '043') units.penalty += amount;
		else if (line.code === '072') units.sunday += amount;
		else if (line.code === '054') units.night += amount;
		else if (line.code === '076') units.crossFoot += amount;
	}
	const workingUnits = units.straight + units.overtime + units.penalty;
	return {
		index,
		weekStart,
		weekEnd: serviceWeekEnd(weekStart),
		lines,
		straightUnits: units.straight,
		overtimeUnits: units.overtime,
		penaltyUnits: units.penalty,
		extendedUnits: 0,
		sundayUnits: units.sunday,
		nightUnits: units.night,
		crossFootUnits: units.crossFoot,
		flsaCents,
		grossCents,
		workingUnits
	};
}

function parseStatement(value: unknown, rates: readonly RateEntry[]): OfficialStatement | null {
	const body = record(value);
	if (!body) return null;
	const payPeriod = whole(body.payPeriod);
	const year = whole(body.year);
	const payDate = dateText(body.payDate);
	const periodStart = dateText(body.periodStart);
	const periodEnd = dateText(body.periodEnd);
	const grossCents = whole(body.grossCents);
	const netCents = whole(body.netCents);
	const yearToDateGrossCents = whole(body.yearToDateGrossCents);
	const yearToDateNetCents = whole(body.yearToDateNetCents);
	if (
		payPeriod === null ||
		payPeriod <= 0 ||
		year === null ||
		!payDate ||
		!periodStart ||
		!periodEnd ||
		grossCents === null ||
		netCents === null ||
		yearToDateGrossCents === null ||
		yearToDateNetCents === null ||
		serviceWeekStart(periodStart) !== periodStart ||
		addCalendarDays(periodStart, 13) !== periodEnd ||
		!Array.isArray(body.weeks) ||
		body.weeks.length !== 2
	) {
		return null;
	}
	const weeks: OfficialWeek[] = [];
	for (const index of [1, 2] as const) {
		const week = record(body.weeks[index - 1]);
		const weekStart = addCalendarDays(periodStart, index === 1 ? 0 : 7);
		if (!week || week.index !== index) return null;
		const lines = parseLines(week.lines, weekStart, rates);
		if (!lines) return null;
		weeks.push(weekFromLines(index, weekStart, lines));
	}
	if (weeks.reduce((sum, week) => sum + week.grossCents, 0) !== grossCents) return null;
	return {
		payPeriod,
		year,
		payDate,
		periodStart,
		periodEnd,
		grossCents,
		netCents,
		yearToDateGrossCents,
		yearToDateNetCents,
		weeks
	};
}

/**
 * Reads a private earnings history. A line that does not match the rate,
 * an unknown earnings code, or a week counted twice makes the document unusable.
 * Personal statements stay out of the repository. Tests pass synthetic documents.
 */
export function parseOfficialPayroll(raw: string): OfficialPayroll | null {
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return null;
	}
	const body = record(parsed);
	if (!body || body.version !== 1 || body.classification !== 'ptf-city-carrier') return null;
	if (typeof body.step !== 'string' || !body.step.trim()) return null;
	if (typeof body.extendedOvertimeValidated !== 'boolean') return null;
	const rates = parseRateTable(JSON.stringify(body.rates));
	if (!rates || rates.length === 0) return null;
	if (!Array.isArray(body.statements) || body.statements.length === 0) return null;
	const statements: OfficialStatement[] = [];
	const seen = new Set<string>();
	let gross = 0;
	let net = 0;
	for (const item of body.statements) {
		const statement = parseStatement(item, rates);
		if (!statement) return null;
		const key = `${statement.year}-${statement.payPeriod}`;
		if (seen.has(key)) return null;
		seen.add(key);
		gross += statement.grossCents;
		net += statement.netCents;
		if (statement.yearToDateGrossCents !== gross || statement.yearToDateNetCents !== net)
			return null;
		statements.push(statement);
	}
	for (const code of statements.flatMap((statement) =>
		statement.weeks.flatMap((week) => week.lines.map((line) => line.code))
	)) {
		if (code !== 'FLSA' && !WORK_CODES.has(code) && !['072', '054', '076'].includes(code))
			return null;
	}
	return {
		version: 1,
		classification: 'ptf-city-carrier',
		step: body.step.trim(),
		extendedOvertimeValidated: body.extendedOvertimeValidated,
		rates,
		statements
	};
}

export function officialWeeks(history: OfficialPayroll): OfficialWeek[] {
	return history.statements
		.flatMap((statement) => statement.weeks)
		.sort((left, right) => left.weekStart.localeCompare(right.weekStart));
}

export function summarizeOfficial(history: OfficialPayroll): OfficialSummary {
	const weeks = officialWeeks(history);
	const summary = weeks.reduce(
		(total, week) => ({
			weeks: total.weeks + 1,
			grossCents: total.grossCents + week.grossCents,
			netCents: total.netCents,
			workingUnits: total.workingUnits + week.workingUnits,
			straightUnits: total.straightUnits + week.straightUnits,
			overtimeUnits: total.overtimeUnits + week.overtimeUnits,
			penaltyUnits: total.penaltyUnits + week.penaltyUnits,
			extendedUnits: total.extendedUnits + week.extendedUnits,
			sundayUnits: total.sundayUnits + week.sundayUnits,
			nightUnits: total.nightUnits + week.nightUnits,
			crossFootUnits: total.crossFootUnits + week.crossFootUnits,
			flsaCents: total.flsaCents + week.flsaCents,
			annualizedGrossCents: null,
			rollingEightWeekAnnualCents: null
		}),
		{
			weeks: 0,
			grossCents: 0,
			netCents: history.statements.reduce((sum, statement) => sum + statement.netCents, 0),
			workingUnits: 0,
			straightUnits: 0,
			overtimeUnits: 0,
			penaltyUnits: 0,
			extendedUnits: 0,
			sundayUnits: 0,
			nightUnits: 0,
			crossFootUnits: 0,
			flsaCents: 0,
			annualizedGrossCents: null,
			rollingEightWeekAnnualCents: null
		}
	);
	const annualizedGrossCents =
		summary.weeks === 0 ? null : roundDiv(summary.grossCents * 52, summary.weeks);
	const rollingEightWeekAnnualCents =
		summary.weeks >= 8
			? roundDiv(weeks.slice(-8).reduce((sum, week) => sum + week.grossCents, 0) * 52, 8)
			: null;
	return { ...summary, annualizedGrossCents, rollingEightWeekAnnualCents };
}
