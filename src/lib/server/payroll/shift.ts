import type { PremiumRule } from './parameters';
import {
	UNITS_PER_DAY,
	boundaryFringes,
	calendarDayOrNull,
	covers,
	mealUnitsFromLunchMinutes,
	nightFringes,
	christmasRanges,
	nightRanges,
	parseClock,
	sundayRanges,
	type Range
} from './clock';

export type ShiftInput = {
	date: string | null;
	start: string | null;
	end: string | null;
	lunchMinutes: number | null;
	lunchStart: string | null;
	/** Optional Out-to-Lunch / In-from-Lunch rings. When both parse, they set meal length and placement. */
	outLunch?: string | null;
	inLunch?: string | null;
};

export type TourUnit = {
	sunday: boolean;
	/** Clock unit falls on December 25. Observance days are not included. */
	christmas: boolean;
};

/**
 * A complete shift has one paid length and one night and Sunday result.
 * Paid length can be known while night or Sunday premium is not, when the
 * meal length is known and its position is not. Dollars are withheld in that
 * case. Missing clock rings and a missing meal length stay unknown.
 */
export type ShiftMeasurement = {
	date: string | null;
	status: 'complete' | 'incomplete';
	reasons: string[];
	paidUnits: number | null;
	nightUnits: number | null;
	sundayUnits: number | null;
	tour: TourUnit[] | null;
};

type Placement = {
	nightUnits: number;
	sundayUnits: number;
	tour: TourUnit[];
};

function blank(date: string | null, reasons: string[]): ShiftMeasurement {
	return {
		date,
		status: 'incomplete',
		reasons,
		paidUnits: null,
		nightUnits: null,
		sundayUnits: null,
		tour: null
	};
}

function paidIndexes(start: number, end: number, meal: Range | null): number[] {
	const units: number[] = [];
	for (let unit = start; unit < end; unit += 1) {
		if (meal && unit >= meal.start && unit < meal.end) continue;
		units.push(unit);
	}
	return units;
}

function classifyUnits(
	units: readonly number[],
	ranges: readonly Range[],
	fringes: readonly Range[]
): { count: number; flags: boolean[] } {
	const flags = units.map((unit) => covers(unit, ranges));
	const selected = units.filter((_, index) => flags[index]);
	if (selected.length === 0) return { count: 0, flags: flags.map(() => false) };
	if (selected.every((unit) => covers(unit, fringes))) {
		return { count: 0, flags: flags.map(() => false) };
	}
	return { count: selected.length, flags };
}

function placementSignature(
	start: number,
	end: number,
	meal: Range | null,
	date: string,
	rule: PremiumRule
): Placement {
	const units = paidIndexes(start, end, meal);
	const spanEnd = Math.max(end, 1);
	const night = classifyUnits(
		units,
		nightRanges(spanEnd, rule.nightStartUnit, rule.nightEndUnit),
		nightFringes(spanEnd, rule.nightStartUnit, rule.nightEndUnit, rule.leewayUnits)
	);
	const sundays = sundayRanges(date, spanEnd);
	const sunday = classifyUnits(units, sundays, boundaryFringes(sundays, rule.leewayUnits));
	const christmas = classifyUnits(units, christmasRanges(date, spanEnd), []);
	return {
		nightUnits: night.count,
		sundayUnits: sunday.count,
		tour: sunday.flags.map((flag, index) => ({
			sunday: flag,
			christmas: christmas.flags[index] === true
		}))
	};
}

function samePlacement(left: Placement, right: Placement): boolean {
	if (left.nightUnits !== right.nightUnits || left.sundayUnits !== right.sundayUnits) return false;
	if (left.tour.length !== right.tour.length) return false;
	return left.tour.every(
		(unit, index) =>
			unit.sunday === right.tour[index]?.sunday && unit.christmas === right.tour[index]?.christmas
	);
}

function mealPlacements(
	start: number,
	end: number,
	mealUnits: number,
	lunchStart: number | null
): { meals: Range[]; reason: string | null } {
	if (mealUnits === 0) {
		if (lunchStart !== null) return { meals: [], reason: 'lunch-contradiction' };
		return { meals: [], reason: null };
	}
	if (end - start < mealUnits) return { meals: [], reason: 'lunch-longer-than-shift' };
	if (lunchStart === null) {
		const meals: Range[] = [];
		for (let at = start; at + mealUnits <= end; at += 1) {
			meals.push({ start: at, end: at + mealUnits });
		}
		return { meals, reason: null };
	}
	const fits = [lunchStart, lunchStart + UNITS_PER_DAY].filter(
		(at) => at >= start && at + mealUnits <= end
	);
	if (fits.length === 0) return { meals: [], reason: 'lunch-outside-shift' };
	return {
		meals: fits.map((at) => ({ start: at, end: at + mealUnits })),
		reason: null
	};
}

export function measureShift(shift: ShiftInput, rule: PremiumRule | null): ShiftMeasurement {
	const date = shift.date ? calendarDayOrNull(shift.date) : null;
	if (!date) return blank(null, ['missing-date']);
	if (!rule) return blank(date, ['no-pay-rule']);
	if (!shift.start) return blank(date, ['missing-start']);
	if (!shift.end) return blank(date, ['missing-end']);
	const start = parseClock(shift.start);
	const endClock = parseClock(shift.end);
	if (start === null || endClock === null) return blank(date, ['invalid-clock']);
	const end = endClock <= start ? endClock + UNITS_PER_DAY : endClock;
	const duration = end - start;
	const outLunch =
		shift.outLunch === undefined || shift.outLunch === null ? null : parseClock(shift.outLunch);
	const inLunch =
		shift.inLunch === undefined || shift.inLunch === null ? null : parseClock(shift.inLunch);
	if (shift.outLunch && outLunch === null) return blank(date, ['invalid-clock']);
	if (shift.inLunch && inLunch === null) return blank(date, ['invalid-clock']);
	if ((outLunch === null) !== (inLunch === null)) {
		return blank(date, ['invalid-lunch']);
	}

	let mealUnits: number;
	let lunchStart: number | null;
	if (outLunch !== null && inLunch !== null) {
		const mealEnd = inLunch <= outLunch ? inLunch + UNITS_PER_DAY : inLunch;
		mealUnits = mealEnd - outLunch;
		if (mealUnits <= 0) return blank(date, ['invalid-lunch']);
		lunchStart = outLunch;
		if (shift.lunchMinutes !== null) {
			const declared = mealUnitsFromLunchMinutes(shift.lunchMinutes);
			if (declared === null || declared !== mealUnits) return blank(date, ['invalid-lunch']);
		}
	} else {
		if (shift.lunchMinutes === null) return blank(date, ['missing-lunch']);
		const resolved = mealUnitsFromLunchMinutes(shift.lunchMinutes);
		if (resolved === null) return blank(date, ['invalid-lunch']);
		mealUnits = resolved;
		lunchStart = shift.lunchStart === null ? null : parseClock(shift.lunchStart);
		if (shift.lunchStart !== null && lunchStart === null) return blank(date, ['invalid-clock']);
	}
	if (duration === 0 && mealUnits === 0 && lunchStart === null) {
		return {
			date,
			status: 'complete',
			reasons: [],
			paidUnits: 0,
			nightUnits: 0,
			sundayUnits: 0,
			tour: []
		};
	}
	const placed = mealPlacements(start, end, mealUnits, lunchStart);
	if (placed.reason) return blank(date, [placed.reason]);
	const samples =
		placed.meals.length === 0
			? [placementSignature(start, end, null, date, rule)]
			: placed.meals.map((meal) => placementSignature(start, end, meal, date, rule));
	const first = samples[0];
	if (!first) return blank(date, ['lunch-outside-shift']);
	const paidUnits = duration - mealUnits;
	if (samples.some((sample) => !samePlacement(sample, first))) {
		return {
			date,
			status: 'incomplete',
			reasons: ['lunch-timing-unknown'],
			paidUnits,
			nightUnits: null,
			sundayUnits: null,
			tour: null
		};
	}
	return {
		date,
		status: 'complete',
		reasons: [],
		paidUnits,
		nightUnits: first.nightUnits,
		sundayUnits: first.sundayUnits,
		tour: first.tour
	};
}
