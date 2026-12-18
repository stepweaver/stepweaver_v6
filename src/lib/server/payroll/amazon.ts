import { weekday } from './clock';

/** Every Sunday tour is an Amazon assignment; the checkbox marks additional days. */
export function amazonDeliveryForNewEntry(date: string, choice: boolean | undefined): boolean {
	return weekday(date) === 0 || choice === true;
}

/** Do not infer a tour from a blank journal row or a paid-leave day. */
export function isAmazonTour(shift: {
	date: string;
	start: string | null;
	end: string | null;
	amazon?: boolean;
}): boolean {
	return (
		shift.amazon === true ||
		((shift.start !== null || shift.end !== null) && weekday(shift.date) === 0)
	);
}
