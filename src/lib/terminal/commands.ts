import {
	environmentStatusLines,
	interpretEnvironmentCommand,
	interpretGlassCommand,
	interpretRainCommand,
	interpretToggleCommand
} from '$lib/effects/control';
import { GRANGER_INDIANA } from '$lib/effects/environment';
import { readSnowSession } from '$lib/effects/snow/session';
import {
	interpretSnowCommand,
	snowMotionLabel,
	snowReport,
	snowStatusReport
} from '$lib/effects/snow/weather';
import { identity } from '$lib/data/identity';
import { resumeData } from '$lib/data/resume-data';
import {
	evaluateKeep,
	evaluateNotation,
	formatRollResult,
	rollDie,
	type DieSource
} from '$lib/dice/engine';
import { startContact } from './contact-wizard';
import type { AdventureStorage } from './games/adventure';
import { codexOpening, type CodexLibrary } from './codex';
import { destinationNames, resolveDestination } from './routes';
import type { ShellEffect, TerminalLine } from './types';

export const SHELL_HOST = 'user@stepweaver.dev';
export const PROMPT = `${SHELL_HOST}:~$`;

export type { LineVariant, ShellEffect, ShellMode, TerminalLine } from './types';

export type CommandResult = {
	lines: TerminalLine[];
	clear?: boolean;
	enter?: 'codex' | 'contact' | 'blackjack' | 'adventure';
	effect?: ShellEffect;
	contact?: ReturnType<typeof startContact>['draft'];
};

export type CommandGuideEntry = {
	command: string;
	summary: string;
};

export type CommandModule = {
	title: string;
	tag: string;
	body: string;
	command: string;
};

export type DispatchContext = {
	library?: CodexLibrary;
	rollDie?: DieSource;
	now?: () => string;
	clock?: () => number;
	random?: () => number;
	adventureStorage?: AdventureStorage | null;
};

type CommandSpec = {
	name: string;
	usage: string;
	summary: string;
	run: (_args: string[], _context: DispatchContext) => CommandResult;
};

const MODULES: readonly CommandModule[] = [
	{
		title: 'Resume',
		tag: 'MOD-01',
		body: 'Experience, education, and skills from the résumé on this site, with the current PDF.',
		command: 'resume'
	},
	{
		title: 'Codex',
		tag: 'MOD-02',
		body: 'Browse the published writing on this site. ls lists posts, cat opens one, grep filters by tag.',
		command: 'codex'
	},
	{
		title: 'Dice',
		tag: 'MOD-03',
		body: 'Roll notation, advantage, and disadvantage. The same engine runs on /dice-roller.',
		command: 'roll'
	},
	{
		title: 'Weather',
		tag: 'MOD-04',
		body: 'City lookup and a forecast labeled in city local time. With no city, the reading is Granger, Indiana.',
		command: 'weather'
	},
	{
		title: 'Contact',
		tag: 'MOD-05',
		body: 'A message wizard that sends through the contact form checks.',
		command: 'contact'
	},
	{
		title: 'λlambda',
		tag: 'MOD-06',
		body: 'Ask the public-site assistant. The same backend answers the site chat.',
		command: 'chat'
	},
	{
		title: 'Games',
		tag: 'MOD-07',
		body: 'Blackjack, and a text adventure with save, restore, and restart.',
		command: 'blackjack'
	},
	{
		title: 'Snow',
		tag: 'MOD-08',
		body: 'Pixel snow on the glass. Light, heavy, blizzard, off, clear, status, or automatic Granger weather.',
		command: 'snow'
	},
	{
		title: 'Environment',
		tag: 'MOD-09',
		body: 'Rain, wet glass, heat, fog, and storms. Manual scenes ignore Granger. environment auto follows it again.',
		command: 'environment'
	}
];

function line(
	content: string,
	variant: TerminalLine['variant'] = 'default',
	href?: string
): TerminalLine {
	return href ? { content, variant, href } : { content, variant };
}

function resumeLines(): TerminalLine[] {
	const lines: TerminalLine[] = [
		line(`${resumeData.identity.title} / RESUME`, 'success'),
		line(resumeData.identity.subtitle, 'lambda'),
		line(`${identity.location} · ${identity.email}`, 'dimmed'),
		line(''),
		line(`Current PDF: ${identity.links.resumePdf}`, 'success', identity.links.resumePdf),
		line(`Resume page: ${identity.links.resume}`, 'dimmed', identity.links.resume),
		line(''),
		line(resumeData.summary.title, 'lambda'),
		line(resumeData.summary.practice),
		...resumeData.summary.body.map((item) => line(item, 'dimmed')),
		line(''),
		line(resumeData.skills.title, 'lambda')
	];

	for (const group of resumeData.skills.groups) {
		lines.push(line(`${group.label}: ${group.items.join(', ')}`));
	}

	lines.push(line(''));
	lines.push(line(resumeData.experience.title, 'lambda'));
	for (const role of resumeData.experience.roles) {
		lines.push(line(`${role.role}, ${role.org}`, 'success'));
		lines.push(line(role.when, 'dimmed'));
		for (const bullet of role.bullets) lines.push(line(`  · ${bullet}`));
		lines.push(line(''));
	}

	lines.push(line(resumeData.education.title, 'lambda'));
	for (const item of resumeData.education.items) lines.push(line(`  · ${item}`));
	return lines;
}

function cdLines(args: string[]): CommandResult {
	const dest = args[0]?.toLowerCase();
	if (!dest) {
		return {
			lines: [
				line('Usage: cd <place>', 'warning'),
				...destinationNames().map((name) => {
					const place = resolveDestination(name);
					return line(`  ${name}: ${place?.href ?? ''}`, 'dimmed');
				})
			]
		};
	}
	const target = resolveDestination(dest);
	if (!target) {
		return {
			lines: [
				line(`Unknown destination: ${dest}`, 'error'),
				line(`Places: ${destinationNames().join(', ')}`, 'dimmed')
			]
		};
	}
	return {
		lines: [
			line(
				target.external
					? `Opening ${target.name}: ${target.href}`
					: `Navigating to ${target.name}...`,
				'success',
				target.href
			)
		],
		effect: { type: 'navigate', href: target.href, external: target.external }
	};
}

function weatherLines(args: string[]): CommandResult {
	const forecast = args.some((arg) => arg === '--forecast' || arg === '-f');
	const query = args
		.filter((arg) => arg !== '--forecast' && arg !== '-f')
		.join(' ')
		.trim();
	if (!query) {
		return {
			lines: [line('Looking up Granger, IN...', 'dimmed')],
			effect: {
				type: 'weather-at',
				lat: GRANGER_INDIANA.lat,
				lon: GRANGER_INDIANA.lon,
				forecast
			}
		};
	}
	return {
		lines: [line(`Looking up ${query}...`, 'dimmed')],
		effect: { type: 'weather', query, forecast }
	};
}

const SNOW_USAGE = 'Usage: snow [light|heavy|blizzard|off|clear|auto|status]';

function snowLines(args: string[]): CommandResult {
	const action = interpretSnowCommand(args);
	if (!action) {
		return { lines: [line(SNOW_USAGE, 'warning')] };
	}
	if (action === 'status') {
		const reduced =
			typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
		const hidden = typeof document !== 'undefined' && document.hidden;
		return {
			lines: snowStatusReport(readSnowSession(), snowMotionLabel(reduced, hidden)).map((entry) =>
				line(entry.content, entry.tone)
			)
		};
	}
	return {
		lines: snowReport(action, readSnowSession().weather).map((entry) =>
			line(entry.content, entry.tone)
		),
		effect: { type: 'snow', action }
	};
}

function environmentLines(args: string[]): CommandResult {
	const action = interpretEnvironmentCommand(args);
	if (!action) return { lines: [line('Usage: environment [auto|status|off]', 'warning')] };
	if (action === 'status') {
		const reduced =
			typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
		const hidden = typeof document !== 'undefined' && document.hidden;
		return {
			lines: environmentStatusLines(reduced, hidden).map((entry) => line(entry.content, entry.tone))
		};
	}
	return {
		lines: [line(`environment: ${action}`, 'success')],
		effect: { type: 'environment', action }
	};
}

function rainLines(args: string[]): CommandResult {
	const action = interpretRainCommand(args);
	if (!action) return { lines: [line('Usage: rain [light|heavy|off]', 'warning')] };
	return {
		lines: [line(`rain: ${action}`, 'success')],
		effect: { type: 'rain', action }
	};
}

function glassLines(args: string[]): CommandResult {
	const action = interpretGlassCommand(args);
	if (!action) return { lines: [line('Usage: glass <on|off>', 'warning')] };
	return {
		lines: [line(`glass: ${action}`, 'success')],
		effect: { type: 'glass', action }
	};
}

function sceneLines(name: 'heat' | 'fog' | 'storm', args: string[]): CommandResult {
	const action = interpretToggleCommand(args);
	if (!action) return { lines: [line(`Usage: ${name} [off]`, 'warning')] };
	const content = `${name}: ${action === 'on' ? name : 'off'}`;
	if (name === 'heat')
		return { lines: [line(content, 'success')], effect: { type: 'heat', action } };
	if (name === 'fog') return { lines: [line(content, 'success')], effect: { type: 'fog', action } };
	return { lines: [line(content, 'success')], effect: { type: 'storm', action } };
}

function chatLines(args: string[]): CommandResult {
	const message = args.join(' ').trim();
	if (!message) return { lines: [line('Usage: chat <message>', 'warning')] };
	return {
		lines: [line('λlambda is thinking...', 'dimmed')],
		effect: { type: 'chat', message }
	};
}

function rollLines(args: string[], context: DispatchContext): CommandResult {
	const raw = args.join(' ').trim();
	if (!raw) {
		return {
			lines: [
				line('Usage: roll <notation>. Examples: 3d6+2, 1d20, advantage, disadvantage.', 'warning')
			]
		};
	}
	const source = context.rollDie ?? ((sides: number) => rollDie(sides));
	const timestamp = context.now?.() ?? new Date().toISOString();
	const lower = raw.toLowerCase();
	try {
		const result =
			lower === 'advantage' || lower === 'adv'
				? evaluateKeep('advantage', source, timestamp)
				: lower === 'disadvantage' || lower === 'dis'
					? evaluateKeep('disadvantage', source, timestamp)
					: evaluateNotation(raw, source, timestamp);
		return {
			lines: formatRollResult(result)
				.split('\n')
				.map((content, index) => line(content, index === 0 ? 'success' : 'lambda'))
		};
	} catch (error) {
		return {
			lines: [line(error instanceof Error ? error.message : 'Roll failed', 'error')]
		};
	}
}

const COMMANDS: readonly CommandSpec[] = [
	{
		name: 'help',
		usage: 'help',
		summary: 'Show commands',
		run: () => ({ lines: helpLines() })
	},
	{
		name: 'clear',
		usage: 'clear',
		summary: 'Clear screen',
		run: () => ({ lines: [], clear: true })
	},
	{
		name: 'resume',
		usage: 'resume',
		summary: 'View experience',
		run: () => ({ lines: resumeLines() })
	},
	{
		name: 'cd',
		usage: 'cd <place>',
		summary: 'Open a listed page',
		run: (args) => cdLines(args)
	},
	{
		name: 'codex',
		usage: 'codex',
		summary: 'Browse published writing',
		run: (_args, context) => ({
			enter: 'codex',
			lines: codexOpening(context.library ?? { status: 'unconfigured', posts: [] })
		})
	},
	{
		name: 'roll',
		usage: 'roll <notation>',
		summary: 'Roll dice',
		run: (args, context) => rollLines(args, context)
	},
	{
		name: 'weather',
		usage: 'weather [city]',
		summary: 'Look up a forecast',
		run: (args) => weatherLines(args)
	},
	{
		name: 'snow',
		usage: 'snow [light|heavy|blizzard|off|clear|auto|status]',
		summary: 'Settle pixel snow on the glass',
		run: (args) => snowLines(args)
	},
	{
		name: 'environment',
		usage: 'environment [auto|status|off]',
		summary: 'Follow Granger weather or turn effects off',
		run: (args) => environmentLines(args)
	},
	{
		name: 'rain',
		usage: 'rain [light|heavy|off]',
		summary: 'Pixel rain on the glass',
		run: (args) => rainLines(args)
	},
	{
		name: 'glass',
		usage: 'glass <on|off>',
		summary: 'Wet glass on the windshield',
		run: (args) => glassLines(args)
	},
	{
		name: 'heat',
		usage: 'heat [off]',
		summary: 'Heat shimmer and haze',
		run: (args) => sceneLines('heat', args)
	},
	{
		name: 'fog',
		usage: 'fog [off]',
		summary: 'Fog and mist',
		run: (args) => sceneLines('fog', args)
	},
	{
		name: 'storm',
		usage: 'storm [off]',
		summary: 'Thunderstorm without rapid flashing',
		run: (args) => sceneLines('storm', args)
	},
	{
		name: 'contact',
		usage: 'contact',
		summary: 'Send a message',
		run: (_args, context) => {
			const started = startContact(context.clock?.() ?? Date.now());
			return { enter: 'contact', lines: started.lines, contact: started.draft };
		}
	},
	{
		name: 'chat',
		usage: 'chat <message>',
		summary: 'Ask λlambda',
		run: (args) => chatLines(args)
	},
	{
		name: 'blackjack',
		usage: 'blackjack | bj',
		summary: 'Play blackjack',
		run: () => ({ enter: 'blackjack', lines: [] })
	},
	{
		name: 'zork',
		usage: 'zork',
		summary: 'Play the terminal adventure',
		run: () => ({
			enter: 'adventure',
			lines: [line('Launching terminal adventure.', 'dimmed'), line('')]
		})
	},
	{
		name: 'cancel',
		usage: 'cancel',
		summary: 'Leave the current mode',
		run: () => ({
			lines: [line('At the main shell, nothing to cancel.', 'dimmed')]
		})
	}
];

export function commandNames(): string[] {
	return COMMANDS.map((command) => command.name);
}

export function commandGuide(): CommandGuideEntry[] {
	return COMMANDS.map((command) => ({ command: command.usage, summary: command.summary }));
}

export function commandModules(): CommandModule[] {
	const names = new Set(commandNames());
	return MODULES.filter((module) => names.has(module.command));
}

export function helpLines(): TerminalLine[] {
	return [
		line('Available commands:', 'success'),
		line(''),
		...commandGuide().map((entry) => line(`  ${entry.command}: ${entry.summary}`)),
		line(''),
		line('Dice roller: /dice-roller', 'dimmed', '/dice-roller'),
		line('Type a command and press Enter.', 'dimmed')
	];
}

export function bannerLines(): TerminalLine[] {
	return [
		line('stepweaver.dev terminal', 'success'),
		line('Type "help" for available commands.', 'dimmed'),
		line('')
	];
}

export function parseCommand(input: string): { name: string; args: string[] } | null {
	const parts = input.trim().split(/\s+/).filter(Boolean);
	const name = parts[0]?.toLowerCase();
	if (!name) return null;
	return { name, args: parts.slice(1) };
}

export function dispatchCommand(input: string, context: DispatchContext = {}): CommandResult {
	const parsed = parseCommand(input);
	if (!parsed) return { lines: [] };
	const name = parsed.name === 'bj' ? 'blackjack' : parsed.name;
	const command = COMMANDS.find((entry) => entry.name === name);
	if (!command) {
		return {
			lines: [
				line(`Command not found: ${parsed.name}`, 'error'),
				line("Type 'help' for available commands.", 'dimmed')
			]
		};
	}
	return command.run(parsed.args, context);
}
