import { weekday } from './clock';

/**
 * Default for a new log entry created in a form.
 * Sunday starts checked. The person entering the row can clear it.
 * A weekday or a holiday that is not Sunday starts unchecked.
 * Reading an existing row never calls this. A blank checkbox stays off,
 * including historical Sundays.
 */
export function amazonDeliveryForNewEntry(date: string, choice: boolean | undefined): boolean {
	if (typeof choice === 'boolean') return choice;
	return weekday(date) === 0;
}
