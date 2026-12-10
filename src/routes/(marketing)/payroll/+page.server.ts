import { dev } from '$app/environment';
import { fail, redirect, type Actions, type RequestEvent } from '@sveltejs/kit';
import {
	carrierCycleRequestFromPlatform,
	payrollRequestFromPlatform,
	readServerEnv
} from '$lib/server/env';
import {
	applyAttendanceDay,
	applyHoldDownCreate,
	applyHoldDownStatus,
	applyScheduleDay,
	applyScheduleMode,
	applyTerminology
} from '$lib/server/carrier/actions';
import {
	loadCarrierCycleState,
	loadCarrierCycleStateForMutation,
	saveCarrierCycleState
} from '$lib/server/carrier/storage';
import {
	applyActivityEntry,
	applyActivityRemoval,
	applyDiscrepancy,
	applyDiscrepancyRemoval,
	applyReportProfile
} from '$lib/carrier/report-log';
import type { CarrierCycleState } from '$lib/carrier/state';
import { deriveAssignmentStatus } from '$lib/carrier/holddown';
import { presentCarrierWorkspace, type WorkspaceTab } from '$lib/carrier/workspace';
import { attachRouteLabels } from '$lib/payroll/report';
import { uspsPayPeriod } from '$lib/server/payroll/clock';
import {
	csrfAccepted,
	issueSignedToken,
	PAYROLL_COOKIE_PATH,
	PAYROLL_CSRF_COOKIE,
	PAYROLL_NOTICE_COOKIE,
	PAYROLL_SESSION_COOKIE,
	PAYROLL_SESSION_SECONDS,
	passphraseMatches,
	payrollCookieOptions,
	payrollLoginDecision,
	resolvePayrollGate,
	signedTokenValid
} from '$lib/server/payroll/access';
import { addCalendarDays, localCalendarDay } from '$lib/journal/mileage';
import { amazonDeliveryForNewEntry } from '$lib/server/payroll/amazon';
import { appendTourEntry, updateTourCrossCraft } from '$lib/server/payroll/entry-write';
import { updateFieldJournalEntry } from '$lib/server/payroll/journal-write';
import { invalidatePublicMileageCache } from '$lib/server/journal/load';
import { loadPayroll } from '$lib/server/payroll/load';
import { updatePrivateNote } from '$lib/server/payroll/note-write';
import { appendPayRate } from '$lib/server/payroll/rate-write';
import type { PageServerLoad } from './$types';

export const prerender = false;

/** Secure cookies on production HTTPS; plain HTTP local/e2e must stay readable in WebKit. */
function cookieOptions(maxAge: number) {
	return payrollCookieOptions(maxAge, !dev);
}

const PRIVATE_HEADERS = {
	'cache-control': 'private, no-store',
	'cdn-cache-control': 'no-store',
	vary: 'cookie',
	'x-robots-tag': 'noindex'
};

type GateForm = {
	loginError: string;
	rateError: string;
	entryError: string;
	noteError: string;
	journalError: string;
	cycleError: string;
	crossCraftError: string;
	reportError: string;
};

function workspaceTab(value: string | null): WorkspaceTab {
	if (value === 'schedule' || value === 'timecard' || value === 'earnings') return value;
	return 'timecard';
}

function nowSeconds(): number {
	return Math.floor(Date.now() / 1000);
}

function clientAddress(event: RequestEvent): string | null {
	try {
		return event.getClientAddress();
	} catch {
		return null;
	}
}

function textField(form: FormData, name: string, max: number): string | null {
	const value = form.get(name);
	if (typeof value !== 'string' || value.length > max) return null;
	return value;
}

function boundedText(
	form: FormData,
	name: string,
	max: number
): { ok: true; value: string } | { ok: false } {
	const value = form.get(name);
	if (value === null) return { ok: true, value: '' };
	if (typeof value !== 'string' || value.length > max) return { ok: false };
	return { ok: true, value };
}

function crossCraftFields(form: FormData):
	| {
			ok: true;
			fields: {
				crossCraft: string;
				crossCraftScope: string;
				crossCraftRuralHours: string;
				crossCraftNotes: string;
				crossCraftMultiplier: string;
				crossCraftStatus: string;
				crossCraftAwarded: string;
				crossCraftPaid: string;
				crossCraftPaymentDate: string;
				crossCraftPaymentPeriod: string;
			};
	  }
	| { ok: false } {
	const crossCraft = boundedText(form, 'crossCraft', 8);
	const scope = boundedText(form, 'crossCraftScope', 8);
	const ruralHours = boundedText(form, 'crossCraftRuralHours', 8);
	const notes = boundedText(form, 'crossCraftNotes', 280);
	const multiplier = boundedText(form, 'crossCraftMultiplier', 8);
	const status = boundedText(form, 'crossCraftStatus', 16);
	const awarded = boundedText(form, 'crossCraftAwarded', 16);
	const paid = boundedText(form, 'crossCraftPaid', 16);
	const paymentDate = boundedText(form, 'crossCraftPaymentDate', 10);
	const paymentPeriod = boundedText(form, 'crossCraftPaymentPeriod', 32);
	if (
		!crossCraft.ok ||
		!scope.ok ||
		!ruralHours.ok ||
		!notes.ok ||
		!multiplier.ok ||
		!status.ok ||
		!awarded.ok ||
		!paid.ok ||
		!paymentDate.ok ||
		!paymentPeriod.ok
	) {
		return { ok: false };
	}
	return {
		ok: true,
		fields: {
			crossCraft: crossCraft.value,
			crossCraftScope: scope.value,
			crossCraftRuralHours: ruralHours.value,
			crossCraftNotes: notes.value,
			crossCraftMultiplier: multiplier.value,
			crossCraftStatus: status.value,
			crossCraftAwarded: awarded.value,
			crossCraftPaid: paid.value,
			crossCraftPaymentDate: paymentDate.value,
			crossCraftPaymentPeriod: paymentPeriod.value
		}
	};
}

function secrets(event: RequestEvent) {
	return {
		accessKey: readServerEnv(event.platform, 'PAYROLL_ACCESS_KEY'),
		sessionSecret: readServerEnv(event.platform, 'PAYROLL_SESSION_SECRET')
	};
}

async function csrfToken(
	event: RequestEvent,
	sessionSecret: string | undefined
): Promise<string | null> {
	if (!sessionSecret) return null;
	const now = nowSeconds();
	const current = event.cookies.get(PAYROLL_CSRF_COOKIE);
	if (await signedTokenValid(sessionSecret, current, now, PAYROLL_SESSION_SECONDS)) {
		return current ?? null;
	}
	const next = await issueSignedToken(sessionSecret, now, PAYROLL_SESSION_SECONDS);
	event.cookies.set(PAYROLL_CSRF_COOKIE, next, cookieOptions(PAYROLL_SESSION_SECONDS));
	return next;
}

function rejected(status: number, patch: Partial<GateForm>) {
	return fail(status, {
		loginError: patch.loginError ?? '',
		rateError: patch.rateError ?? '',
		entryError: patch.entryError ?? '',
		noteError: patch.noteError ?? '',
		journalError: patch.journalError ?? '',
		cycleError: patch.cycleError ?? '',
		crossCraftError: patch.crossCraftError ?? '',
		reportError: patch.reportError ?? ''
	});
}

function returnTo(event: RequestEvent, path = '/payroll'): never {
	event.setHeaders(PRIVATE_HEADERS);
	redirect(303, path);
}

async function requireOpenGate(event: RequestEvent) {
	const { accessKey, sessionSecret } = secrets(event);
	const gate = await resolvePayrollGate({
		accessKey,
		sessionSecret,
		sessionCookie: event.cookies.get(PAYROLL_SESSION_COOKIE),
		nowSeconds: nowSeconds()
	});
	return { gate, sessionSecret, accessKey };
}

export const load: PageServerLoad = async (event) => {
	event.setHeaders(PRIVATE_HEADERS);
	const { accessKey, sessionSecret } = secrets(event);
	const gate = await resolvePayrollGate({
		accessKey,
		sessionSecret,
		sessionCookie: event.cookies.get(PAYROLL_SESSION_COOKIE),
		nowSeconds: nowSeconds()
	});
	const csrf = await csrfToken(event, sessionSecret);
	const noticeKind = event.cookies.get(PAYROLL_NOTICE_COOKIE);
	const notice =
		noticeKind === 'rate-added'
			? 'The new rate is on file. Older rows were not changed.'
			: noticeKind === 'entry-added'
				? 'The tour is on file. Older rows were not changed.'
				: noticeKind === 'note-saved'
					? 'The private note is on file. Clock rings were not changed.'
					: noticeKind === 'journal-saved'
						? 'Field Journal fields are on file. Clock rings and private notes were not changed.'
						: noticeKind === 'cross-craft-saved'
							? 'The cross-craft record is on file. Clock rings were not changed.'
							: noticeKind === 'documentation-saved'
								? 'The shift note is on file. Clock rings and pay were not changed.'
								: null;
	if (notice) event.cookies.delete(PAYROLL_NOTICE_COOKIE, { path: PAYROLL_COOKIE_PATH });
	if (gate !== 'open') {
		return {
			gate,
			csrf,
			payroll: null,
			workspace: null,
			canWriteRates: false,
			canWriteEntries: false,
			canWriteCycle: false,
			entryDefaults: null,
			notice: null,
			focusDay: null,
			reportPeriod: null
		};
	}
	const request = payrollRequestFromPlatform(event.platform);
	const cycleRequest = carrierCycleRequestFromPlatform(event.platform);
	const selectedWeekStart = event.url.searchParams.get('week')?.trim() || undefined;
	const tab = workspaceTab(event.url.searchParams.get('view'));
	const month = event.url.searchParams.get('month')?.trim() || undefined;
	const selectedDate = event.url.searchParams.get('day')?.trim() || undefined;
	const payroll = await loadPayroll({
		...request,
		devMode: dev,
		authorized: true,
		selectedWeekStart
	});
	const today = localCalendarDay(new Date());
	const cycleState = await loadCarrierCycleState({
		...cycleRequest,
		devMode: dev,
		authorized: true,
		allowFixture: dev
	});
	const timecardDays =
		payroll.status === 'ok' || payroll.status === 'empty'
			? payroll.view.weeklyDashboard.days.map((day) => ({
					date: day.date,
					workedHours: day.workedHours
				}))
			: [];
	const workspace = presentCarrierWorkspace({
		state: cycleState,
		today,
		tab,
		month,
		selectedDate,
		timecardDays
	});
	const focusDay = selectedDate ?? null;
	const reportPayroll =
		payroll.status === 'ok' || payroll.status === 'empty'
			? {
					...payroll,
					reportCatalog: attachRouteLabels(
						payroll.reportCatalog,
						payroll.reportCatalog.days.map((day) => ({
							date: day.date,
							label: deriveAssignmentStatus(day.date, cycleState.holdDowns).active?.label ?? null
						}))
					)
				}
			: payroll;
	const weekStart =
		reportPayroll.status === 'ok' || reportPayroll.status === 'empty'
			? reportPayroll.view.weeklyDashboard.serviceWeekStart
			: null;
	const reportPeriod = weekStart ? payPeriodRange(weekStart) : null;
	return {
		gate,
		csrf,
		payroll: reportPayroll,
		workspace,
		canWriteRates: Boolean(request.apiKey && request.payRatesDatabaseId),
		canWriteEntries: Boolean(request.apiKey && request.databaseId),
		canWriteCycle: Boolean(cycleRequest.store || (dev && cycleRequest.stateFile)),
		entryDefaults: { date: today, amazon: amazonDeliveryForNewEntry(today, undefined) },
		notice,
		focusDay,
		reportPeriod
	};
};

function payPeriodRange(weekStart: string): { start: string; end: string; label: string } {
	const period = uspsPayPeriod(weekStart);
	const start = period.week === 1 ? weekStart : addCalendarDays(weekStart, -7);
	return {
		start,
		end: addCalendarDays(start, 13),
		label: `Pay period ${period.payPeriod} / ${period.year}`
	};
}

function formFlag(form: FormData, name: string): boolean {
	return form.getAll(name).some((value) => value === 'yes');
}

async function saveDocumentation(
	event: RequestEvent,
	apply: (state: CarrierCycleState, form: FormData) => CarrierCycleState | { error: string }
) {
	const { gate, sessionSecret } = await requireOpenGate(event);
	if (gate !== 'open') returnTo(event);
	const form = await event.request.formData();
	const csrfOk = await csrfAccepted(
		sessionSecret,
		event.cookies.get(PAYROLL_CSRF_COOKIE),
		textField(form, 'csrf', 512) || undefined,
		nowSeconds()
	);
	if (!csrfOk) return rejected(403, { reportError: 'The form expired. Reload and try again.' });
	const cycleRequest = carrierCycleRequestFromPlatform(event.platform);
	const loaded = await loadCarrierCycleStateForMutation({
		...cycleRequest,
		devMode: dev,
		authorized: true
	});
	if (!loaded.ok) return rejected(503, { reportError: loaded.error });
	const next = apply(loaded.state, form);
	if ('error' in next) return rejected(400, { reportError: next.error });
	const saved = await saveCarrierCycleState(
		{ ...cycleRequest, devMode: dev, authorized: true },
		next
	);
	if (!saved.ok) return rejected(503, { reportError: saved.error });
	event.cookies.set(PAYROLL_NOTICE_COOKIE, 'documentation-saved', cookieOptions(60));
	const week = textField(form, 'week', 10)?.trim() ?? '';
	const day = textField(form, 'shiftDate', 10)?.trim() ?? textField(form, 'date', 10)?.trim() ?? '';
	const weekQuery = /^\d{4}-\d{2}-\d{2}$/.test(week) ? `week=${week}` : '';
	const dayQuery = /^\d{4}-\d{2}-\d{2}$/.test(day) ? `day=${day}` : '';
	const query = [weekQuery, dayQuery].filter(Boolean).join('&');
	returnTo(event, query ? `/payroll?view=timecard&${query}` : '/payroll?view=timecard');
}

export const actions: Actions = {
	login: async (event) => {
		const { accessKey, sessionSecret } = secrets(event);
		if (!accessKey || !sessionSecret) {
			return rejected(503, { loginError: 'Payroll access is not configured.' });
		}
		const decision = await payrollLoginDecision({
			devMode: dev,
			clientAddress: clientAddress(event),
			limiter: event.platform?.env?.PAYROLL_RATE_LIMITER ?? null
		});
		if (decision === 'unavailable') return rejected(503, { loginError: 'Sign-in is unavailable.' });
		if (decision === 'limited') {
			return rejected(429, { loginError: 'Too many attempts. Wait and try again.' });
		}
		const form = await event.request.formData();
		const csrfOk = await csrfAccepted(
			sessionSecret,
			event.cookies.get(PAYROLL_CSRF_COOKIE),
			textField(form, 'csrf', 512) || undefined,
			nowSeconds()
		);
		if (!csrfOk) return rejected(403, { loginError: 'The form expired. Reload and try again.' });
		const password = textField(form, 'password', 200);
		if (!password || !(await passphraseMatches(accessKey, password))) {
			return rejected(400, { loginError: 'That passphrase was not accepted.' });
		}
		event.cookies.set(
			PAYROLL_SESSION_COOKIE,
			await issueSignedToken(sessionSecret, nowSeconds(), PAYROLL_SESSION_SECONDS),
			cookieOptions(PAYROLL_SESSION_SECONDS)
		);
		event.setHeaders(PRIVATE_HEADERS);
		redirect(303, '/payroll');
	},
	logout: async (event) => {
		const { sessionSecret } = secrets(event);
		const form = await event.request.formData();
		const csrfOk = await csrfAccepted(
			sessionSecret,
			event.cookies.get(PAYROLL_CSRF_COOKIE),
			textField(form, 'csrf', 512) || undefined,
			nowSeconds()
		);
		if (!csrfOk) return rejected(403, { loginError: 'The form expired. Reload and try again.' });
		event.cookies.delete(PAYROLL_SESSION_COOKIE, { path: PAYROLL_COOKIE_PATH });
		event.cookies.delete(PAYROLL_CSRF_COOKIE, { path: PAYROLL_COOKIE_PATH });
		event.setHeaders(PRIVATE_HEADERS);
		redirect(303, '/payroll');
	},
	addRate: async (event) => {
		const { accessKey, sessionSecret } = secrets(event);
		const gate = await resolvePayrollGate({
			accessKey,
			sessionSecret,
			sessionCookie: event.cookies.get(PAYROLL_SESSION_COOKIE),
			nowSeconds: nowSeconds()
		});
		if (gate !== 'open') {
			event.setHeaders(PRIVATE_HEADERS);
			redirect(303, '/payroll');
		}
		const form = await event.request.formData();
		const csrfOk = await csrfAccepted(
			sessionSecret,
			event.cookies.get(PAYROLL_CSRF_COOKIE),
			textField(form, 'csrf', 512) || undefined,
			nowSeconds()
		);
		if (!csrfOk) return rejected(403, { rateError: 'The form expired. Reload and try again.' });
		const request = payrollRequestFromPlatform(event.platform);
		if (!request.apiKey || !request.payRatesDatabaseId) {
			return rejected(503, {
				rateError: 'The pay-rate database is not configured. No row was added.'
			});
		}
		const notes = textField(form, 'notes', 400);
		if (notes === null) {
			return rejected(400, { rateError: 'Notes need 400 characters or fewer on one line.' });
		}
		const saved = await appendPayRate({
			fetcher: (url, init) => fetch(url, { ...init, redirect: 'manual' }),
			apiKey: request.apiKey,
			databaseId: request.payRatesDatabaseId,
			fields: {
				name: textField(form, 'name', 80) ?? '',
				effective: textField(form, 'effective', 10) ?? '',
				payStep: textField(form, 'payStep', 4) ?? '',
				hourly: textField(form, 'hourly', 16) ?? '',
				annual: textField(form, 'annual', 16) ?? '',
				night: textField(form, 'night', 16) ?? '',
				notes
			}
		});
		if (!saved.ok) return rejected(400, { rateError: saved.error });
		event.cookies.set(PAYROLL_NOTICE_COOKIE, 'rate-added', cookieOptions(60));
		event.setHeaders(PRIVATE_HEADERS);
		redirect(303, '/payroll');
	},
	addEntry: async (event) => {
		const { accessKey, sessionSecret } = secrets(event);
		const gate = await resolvePayrollGate({
			accessKey,
			sessionSecret,
			sessionCookie: event.cookies.get(PAYROLL_SESSION_COOKIE),
			nowSeconds: nowSeconds()
		});
		if (gate !== 'open') {
			event.setHeaders(PRIVATE_HEADERS);
			redirect(303, '/payroll');
		}
		const form = await event.request.formData();
		const csrfOk = await csrfAccepted(
			sessionSecret,
			event.cookies.get(PAYROLL_CSRF_COOKIE),
			textField(form, 'csrf', 512) || undefined,
			nowSeconds()
		);
		if (!csrfOk) return rejected(403, { entryError: 'The form expired. Reload and try again.' });
		const request = payrollRequestFromPlatform(event.platform);
		if (!request.apiKey || !request.databaseId) {
			return rejected(503, {
				entryError: "The Carrier's Log is not configured. No row was added."
			});
		}
		const date = textField(form, 'date', 10) ?? '';
		const crossCraft = crossCraftFields(form);
		if (!crossCraft.ok) {
			return rejected(400, { entryError: 'That cross-craft entry was not accepted.' });
		}
		const amazonRaw = textField(form, 'amazon', 8);
		const amazon = amazonDeliveryForNewEntry(
			date,
			amazonRaw === null || amazonRaw === '' ? false : amazonRaw === 'on' || amazonRaw === 'true'
		)
			? 'on'
			: undefined;
		const saved = await appendTourEntry({
			fetcher: (url, init) => fetch(url, { ...init, redirect: 'manual' }),
			apiKey: request.apiKey,
			databaseId: request.databaseId,
			fields: {
				date,
				beginTour: textField(form, 'beginTour', 8) ?? '',
				endTour: textField(form, 'endTour', 8) ?? '',
				unpaidLunch: textField(form, 'unpaidLunch', 3) ?? 'no',
				lunchMinutes: textField(form, 'lunchMinutes', 6) ?? '',
				lunchStart: textField(form, 'lunchStart', 8) ?? '',
				amazon,
				miles: textField(form, 'miles', 8) ?? '',
				weightLbs: textField(form, 'weightLbs', 8) ?? '',
				publishPublic: textField(form, 'publishPublic', 3) ?? undefined,
				...crossCraft.fields
			}
		});
		if (!saved.ok) return rejected(400, { entryError: saved.error });
		await invalidatePublicMileageCache(request.databaseId, request.cache);
		event.cookies.set(PAYROLL_NOTICE_COOKIE, 'entry-added', cookieOptions(60));
		event.setHeaders(PRIVATE_HEADERS);
		const week = textField(form, 'week', 10)?.trim() ?? '';
		redirect(303, /^\d{4}-\d{2}-\d{2}$/.test(week) ? `/payroll?week=${week}` : '/payroll');
	},
	saveScheduleDay: async (event) => {
		const { gate, sessionSecret } = await requireOpenGate(event);
		if (gate !== 'open') returnTo(event);
		const form = await event.request.formData();
		const csrfOk = await csrfAccepted(
			sessionSecret,
			event.cookies.get(PAYROLL_CSRF_COOKIE),
			textField(form, 'csrf', 512) || undefined,
			nowSeconds()
		);
		if (!csrfOk) return rejected(403, { cycleError: 'The form expired. Reload and try again.' });
		const cycleRequest = carrierCycleRequestFromPlatform(event.platform);
		const loaded = await loadCarrierCycleStateForMutation({
			...cycleRequest,
			devMode: dev,
			authorized: true
		});
		if (!loaded.ok) return rejected(503, { cycleError: loaded.error });
		const next = applyScheduleDay(loaded.state, {
			date: textField(form, 'date', 10) ?? '',
			scheduled: textField(form, 'scheduled', 20) ?? ''
		});
		if ('error' in next) return rejected(400, { cycleError: next.error });
		const saved = await saveCarrierCycleState(
			{ ...cycleRequest, devMode: dev, authorized: true },
			next
		);
		if (!saved.ok) return rejected(503, { cycleError: saved.error });
		const day = textField(form, 'date', 10) ?? '';
		const month = day.slice(0, 7);
		returnTo(event, `/payroll?view=schedule&month=${month}&day=${day}`);
	},
	saveAttendance: async (event) => {
		const { gate, sessionSecret } = await requireOpenGate(event);
		if (gate !== 'open') returnTo(event);
		const form = await event.request.formData();
		const csrfOk = await csrfAccepted(
			sessionSecret,
			event.cookies.get(PAYROLL_CSRF_COOKIE),
			textField(form, 'csrf', 512) || undefined,
			nowSeconds()
		);
		if (!csrfOk) return rejected(403, { cycleError: 'The form expired. Reload and try again.' });
		const cycleRequest = carrierCycleRequestFromPlatform(event.platform);
		const loaded = await loadCarrierCycleStateForMutation({
			...cycleRequest,
			devMode: dev,
			authorized: true
		});
		if (!loaded.ok) return rejected(503, { cycleError: loaded.error });
		const next = applyAttendanceDay(loaded.state, {
			date: textField(form, 'date', 10) ?? '',
			attendance: textField(form, 'attendance', 20) ?? ''
		});
		if ('error' in next) return rejected(400, { cycleError: next.error });
		const saved = await saveCarrierCycleState(
			{ ...cycleRequest, devMode: dev, authorized: true },
			next
		);
		if (!saved.ok) return rejected(503, { cycleError: saved.error });
		const day = textField(form, 'date', 10) ?? '';
		returnTo(event, `/payroll?view=schedule&month=${day.slice(0, 7)}&day=${day}`);
	},
	saveScheduleMode: async (event) => {
		const { gate, sessionSecret } = await requireOpenGate(event);
		if (gate !== 'open') returnTo(event);
		const form = await event.request.formData();
		const csrfOk = await csrfAccepted(
			sessionSecret,
			event.cookies.get(PAYROLL_CSRF_COOKIE),
			textField(form, 'csrf', 512) || undefined,
			nowSeconds()
		);
		if (!csrfOk) return rejected(403, { cycleError: 'The form expired. Reload and try again.' });
		const mode = textField(form, 'mode', 12) ?? '';
		if (mode !== 'variable' && mode !== 'fixed' && mode !== 'rotating') {
			return rejected(400, { cycleError: 'Schedule mode is not recognized.' });
		}
		const cycleRequest = carrierCycleRequestFromPlatform(event.platform);
		const loaded = await loadCarrierCycleStateForMutation({
			...cycleRequest,
			devMode: dev,
			authorized: true
		});
		if (!loaded.ok) return rejected(503, { cycleError: loaded.error });
		const next = applyScheduleMode(loaded.state, mode, {
			weeklyDaysOff: textField(form, 'weeklyDaysOff', 32) ?? '',
			anchorNsd: textField(form, 'anchorNsd', 10) ?? '',
			direction: textField(form, 'direction', 10) ?? ''
		});
		if ('error' in next) return rejected(400, { cycleError: next.error });
		const saved = await saveCarrierCycleState(
			{ ...cycleRequest, devMode: dev, authorized: true },
			next
		);
		if (!saved.ok) return rejected(503, { cycleError: saved.error });
		returnTo(event, '/payroll?view=schedule');
	},
	saveHoldDown: async (event) => {
		const { gate, sessionSecret } = await requireOpenGate(event);
		if (gate !== 'open') returnTo(event);
		const form = await event.request.formData();
		const csrfOk = await csrfAccepted(
			sessionSecret,
			event.cookies.get(PAYROLL_CSRF_COOKIE),
			textField(form, 'csrf', 512) || undefined,
			nowSeconds()
		);
		if (!csrfOk) return rejected(403, { cycleError: 'The form expired. Reload and try again.' });
		const cycleRequest = carrierCycleRequestFromPlatform(event.platform);
		const loaded = await loadCarrierCycleStateForMutation({
			...cycleRequest,
			devMode: dev,
			authorized: true
		});
		if (!loaded.ok) return rejected(503, { cycleError: loaded.error });
		const next = applyHoldDownCreate(loaded.state, {
			id: textField(form, 'id', 40) ?? '',
			label: textField(form, 'label', 80) ?? '',
			submittedOn: textField(form, 'submittedOn', 10) ?? '',
			requestedStart: textField(form, 'requestedStart', 10) ?? '',
			expectedEnd: textField(form, 'expectedEnd', 10) ?? '',
			notes: textField(form, 'notes', 400) ?? ''
		});
		if ('error' in next) return rejected(400, { cycleError: next.error });
		const saved = await saveCarrierCycleState(
			{ ...cycleRequest, devMode: dev, authorized: true },
			next
		);
		if (!saved.ok) return rejected(503, { cycleError: saved.error });
		returnTo(event, '/payroll?view=schedule');
	},
	updateHoldDown: async (event) => {
		const { gate, sessionSecret } = await requireOpenGate(event);
		if (gate !== 'open') returnTo(event);
		const form = await event.request.formData();
		const csrfOk = await csrfAccepted(
			sessionSecret,
			event.cookies.get(PAYROLL_CSRF_COOKIE),
			textField(form, 'csrf', 512) || undefined,
			nowSeconds()
		);
		if (!csrfOk) return rejected(403, { cycleError: 'The form expired. Reload and try again.' });
		const cycleRequest = carrierCycleRequestFromPlatform(event.platform);
		const loaded = await loadCarrierCycleStateForMutation({
			...cycleRequest,
			devMode: dev,
			authorized: true
		});
		if (!loaded.ok) return rejected(503, { cycleError: loaded.error });
		const next = applyHoldDownStatus(loaded.state, {
			id: textField(form, 'id', 40) ?? '',
			action: textField(form, 'action', 20) ?? '',
			confirmedStart: textField(form, 'confirmedStart', 10) ?? '',
			confirmedEnd: textField(form, 'confirmedEnd', 10) ?? ''
		});
		if ('error' in next) return rejected(400, { cycleError: next.error });
		const saved = await saveCarrierCycleState(
			{ ...cycleRequest, devMode: dev, authorized: true },
			next
		);
		if (!saved.ok) return rejected(503, { cycleError: saved.error });
		returnTo(event, '/payroll?view=schedule');
	},
	saveTerminology: async (event) => {
		const { gate, sessionSecret } = await requireOpenGate(event);
		if (gate !== 'open') returnTo(event);
		const form = await event.request.formData();
		const csrfOk = await csrfAccepted(
			sessionSecret,
			event.cookies.get(PAYROLL_CSRF_COOKIE),
			textField(form, 'csrf', 512) || undefined,
			nowSeconds()
		);
		if (!csrfOk) return rejected(403, { cycleError: 'The form expired. Reload and try again.' });
		const cycleRequest = carrierCycleRequestFromPlatform(event.platform);
		const loaded = await loadCarrierCycleStateForMutation({
			...cycleRequest,
			devMode: dev,
			authorized: true
		});
		if (!loaded.ok) return rejected(503, { cycleError: loaded.error });
		const next = applyTerminology(loaded.state, textField(form, 'terminology', 12) ?? '');
		if ('error' in next) return rejected(400, { cycleError: next.error });
		const saved = await saveCarrierCycleState(
			{ ...cycleRequest, devMode: dev, authorized: true },
			next
		);
		if (!saved.ok) return rejected(503, { cycleError: saved.error });
		returnTo(event, '/payroll?view=schedule');
	},
	saveCrossCraft: async (event) => {
		const { accessKey, sessionSecret } = secrets(event);
		const gate = await resolvePayrollGate({
			accessKey,
			sessionSecret,
			sessionCookie: event.cookies.get(PAYROLL_SESSION_COOKIE),
			nowSeconds: nowSeconds()
		});
		if (gate !== 'open') {
			event.setHeaders(PRIVATE_HEADERS);
			redirect(303, '/payroll');
		}
		const form = await event.request.formData();
		const csrfOk = await csrfAccepted(
			sessionSecret,
			event.cookies.get(PAYROLL_CSRF_COOKIE),
			textField(form, 'csrf', 512) || undefined,
			nowSeconds()
		);
		if (!csrfOk) {
			return rejected(403, { crossCraftError: 'The form expired. Reload and try again.' });
		}
		const request = payrollRequestFromPlatform(event.platform);
		if (!request.apiKey || !request.databaseId) {
			return rejected(503, {
				crossCraftError:
					"The Carrier's Log is not configured. The cross-craft record was not saved."
			});
		}
		const crossCraft = crossCraftFields(form);
		if (!crossCraft.ok) {
			return rejected(400, { crossCraftError: 'That cross-craft entry was not accepted.' });
		}
		const week = textField(form, 'week', 10)?.trim() ?? '';
		const saved = await updateTourCrossCraft({
			fetcher: (url, init) => fetch(url, { ...init, redirect: 'manual' }),
			apiKey: request.apiKey,
			databaseId: request.databaseId,
			fields: {
				pageId: textField(form, 'pageId', 64) ?? '',
				...crossCraft.fields
			}
		});
		if (!saved.ok) return rejected(400, { crossCraftError: saved.error });
		event.cookies.set(PAYROLL_NOTICE_COOKIE, 'cross-craft-saved', cookieOptions(60));
		event.setHeaders(PRIVATE_HEADERS);
		redirect(
			303,
			/^\d{4}-\d{2}-\d{2}$/.test(week)
				? `/payroll?view=timecard&week=${week}`
				: '/payroll?view=timecard'
		);
	},
	savePrivateNote: async (event) => {
		const { accessKey, sessionSecret } = secrets(event);
		const gate = await resolvePayrollGate({
			accessKey,
			sessionSecret,
			sessionCookie: event.cookies.get(PAYROLL_SESSION_COOKIE),
			nowSeconds: nowSeconds()
		});
		if (gate !== 'open') {
			event.setHeaders(PRIVATE_HEADERS);
			redirect(303, '/payroll');
		}
		const form = await event.request.formData();
		const csrfOk = await csrfAccepted(
			sessionSecret,
			event.cookies.get(PAYROLL_CSRF_COOKIE),
			textField(form, 'csrf', 512) || undefined,
			nowSeconds()
		);
		if (!csrfOk) return rejected(403, { noteError: 'The form expired. Reload and try again.' });
		const request = payrollRequestFromPlatform(event.platform);
		if (!request.apiKey || !request.databaseId) {
			return rejected(503, {
				noteError: "The Carrier's Log is not configured. The note was not saved."
			});
		}
		const week = textField(form, 'week', 10)?.trim() ?? '';
		const noteRaw = form.get('note');
		const note = typeof noteRaw === 'string' ? noteRaw : '';
		const saved = await updatePrivateNote({
			fetcher: (url, init) => fetch(url, { ...init, redirect: 'manual' }),
			apiKey: request.apiKey,
			databaseId: request.databaseId,
			fields: {
				pageId: textField(form, 'pageId', 64) ?? '',
				note,
				week
			}
		});
		if (!saved.ok) return rejected(400, { noteError: saved.error });
		event.cookies.set(PAYROLL_NOTICE_COOKIE, 'note-saved', cookieOptions(60));
		event.setHeaders(PRIVATE_HEADERS);
		redirect(
			303,
			/^\d{4}-\d{2}-\d{2}$/.test(week)
				? `/payroll?view=timecard&week=${week}`
				: '/payroll?view=timecard'
		);
	},
	saveFieldJournal: async (event) => {
		const { accessKey, sessionSecret } = secrets(event);
		const gate = await resolvePayrollGate({
			accessKey,
			sessionSecret,
			sessionCookie: event.cookies.get(PAYROLL_SESSION_COOKIE),
			nowSeconds: nowSeconds()
		});
		if (gate !== 'open') {
			event.setHeaders(PRIVATE_HEADERS);
			redirect(303, '/payroll');
		}
		const form = await event.request.formData();
		const csrfOk = await csrfAccepted(
			sessionSecret,
			event.cookies.get(PAYROLL_CSRF_COOKIE),
			textField(form, 'csrf', 512) || undefined,
			nowSeconds()
		);
		if (!csrfOk) return rejected(403, { journalError: 'The form expired. Reload and try again.' });
		const request = payrollRequestFromPlatform(event.platform);
		if (!request.apiKey || !request.databaseId) {
			return rejected(503, {
				journalError: "The Carrier's Log is not configured. Field Journal was not updated."
			});
		}
		const week = textField(form, 'week', 10)?.trim() ?? '';
		const publishRaw = textField(form, 'publishPublic', 3);
		const saved = await updateFieldJournalEntry({
			fetcher: (url, init) => fetch(url, { ...init, redirect: 'manual' }),
			apiKey: request.apiKey,
			databaseId: request.databaseId,
			fields: {
				pageId: textField(form, 'pageId', 64) ?? '',
				miles: textField(form, 'miles', 8) ?? '',
				weightLbs: textField(form, 'weightLbs', 8) ?? '',
				// Unchecked checkboxes are omitted from FormData — treat that as an explicit opt-out.
				publishPublic: publishRaw === 'yes' ? 'yes' : 'no',
				week
			}
		});
		if (!saved.ok) return rejected(400, { journalError: saved.error });
		await invalidatePublicMileageCache(request.databaseId, request.cache);
		event.cookies.set(PAYROLL_NOTICE_COOKIE, 'journal-saved', cookieOptions(60));
		event.setHeaders(PRIVATE_HEADERS);
		redirect(
			303,
			/^\d{4}-\d{2}-\d{2}$/.test(week)
				? `/payroll?view=timecard&week=${week}`
				: '/payroll?view=timecard'
		);
	},
	saveReportProfile: async (event) =>
		saveDocumentation(event, (state, form) =>
			applyReportProfile(state, {
				displayName: textField(form, 'displayName', 80) ?? '',
				position: textField(form, 'position', 80) ?? '',
				station: textField(form, 'station', 80) ?? ''
			})
		),
	saveActivity: async (event) =>
		saveDocumentation(event, (state, form) =>
			applyActivityEntry(state, {
				id: textField(form, 'id', 40) ?? '',
				shiftDate: textField(form, 'shiftDate', 10) ?? '',
				category: textField(form, 'category', 32) ?? '',
				body: textField(form, 'body', 500) ?? '',
				eventTime: textField(form, 'eventTime', 5) ?? '',
				includeInReport: formFlag(form, 'includeInReport'),
				supervisorName: textField(form, 'supervisorName', 80) ?? ''
			})
		),
	deleteActivity: async (event) =>
		saveDocumentation(event, (state, form) =>
			applyActivityRemoval(state, textField(form, 'id', 40) ?? '')
		),
	saveDiscrepancy: async (event) =>
		saveDocumentation(event, (state, form) =>
			applyDiscrepancy(state, {
				id: textField(form, 'id', 40) ?? '',
				shiftDate: textField(form, 'shiftDate', 10) ?? '',
				personalHours: textField(form, 'personalHours', 8) ?? '',
				officialHours: textField(form, 'officialHours', 8) ?? '',
				observedOn: textField(form, 'observedOn', 10) ?? '',
				description: textField(form, 'description', 500) ?? '',
				requestedCorrection: textField(form, 'requestedCorrection', 500) ?? '',
				status: textField(form, 'status', 32) ?? '',
				includeInReport: formFlag(form, 'includeInReport'),
				supervisorName: textField(form, 'supervisorName', 80) ?? ''
			})
		),
	deleteDiscrepancy: async (event) =>
		saveDocumentation(event, (state, form) =>
			applyDiscrepancyRemoval(state, textField(form, 'id', 40) ?? '')
		)
};
