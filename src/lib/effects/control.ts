import { readEnvironmentPreference } from '$lib/effects/environment';
import {
	readManual,
	setGlassEnabled,
	setManualAtmosphere,
	type ManualAtmosphere
} from '$lib/effects/manual';
import { observationAge, observationIsFresh } from '$lib/effects/observation';
import {
	applySnowAction,
	enableEnvironmentForManual,
	readSnowSession,
	setEnvironmentalEffects
} from '$lib/effects/snow/session';
import { snowMotionLabel } from '$lib/effects/snow/weather';
import { environmentStatus, resolveChannels } from './conditions';

export function interpretEnvironmentCommand(args: string[]): 'auto' | 'status' | 'off' | null {
	if (args.length !== 1) return null;
	const word = args[0]?.toLowerCase();
	if (word === 'auto' || word === 'status' || word === 'off') return word;
	return null;
}

export function interpretRainCommand(
	args: string[]
): 'light' | 'moderate' | 'heavy' | 'off' | null {
	if (args.length > 1) return null;
	const word = args[0]?.toLowerCase();
	if (!word) return 'moderate';
	if (word === 'light' || word === 'heavy' || word === 'off') return word;
	return null;
}

export function interpretToggleCommand(args: string[]): 'on' | 'off' | null {
	if (args.length > 1) return null;
	const word = args[0]?.toLowerCase();
	if (!word) return 'on';
	if (word === 'on' || word === 'off') return word;
	return null;
}

export function interpretGlassCommand(args: string[]): 'on' | 'off' | null {
	if (args.length !== 1) return null;
	const word = args[0]?.toLowerCase();
	if (word === 'on' || word === 'off') return word;
	return null;
}

export function applyEnvironmentCommand(action: 'auto' | 'off') {
	if (action === 'off') setEnvironmentalEffects(false);
	else applySnowAction('auto');
}

export function applyRainCommand(action: 'light' | 'moderate' | 'heavy' | 'off') {
	if (action === 'off') {
		releaseChannel('rain');
		return;
	}
	setManualAtmosphere({ kind: 'rain', intensity: action });
	enableEnvironmentForManual();
}

export function applyHeatCommand(action: 'on' | 'off') {
	if (action === 'off') {
		releaseChannel('heat');
		return;
	}
	setManualAtmosphere({ kind: 'heat' });
	enableEnvironmentForManual();
}

export function applyFogCommand(action: 'on' | 'off') {
	if (action === 'off') {
		releaseChannel('fog');
		return;
	}
	setManualAtmosphere({ kind: 'fog' });
	enableEnvironmentForManual();
}

export function applyStormCommand(action: 'on' | 'off') {
	if (action === 'off') {
		releaseChannel('storm');
		return;
	}
	setManualAtmosphere({ kind: 'storm' });
	enableEnvironmentForManual();
}

export function applyGlassCommand(action: 'on' | 'off') {
	if (action === 'off') {
		setGlassEnabled(false);
		return;
	}
	if (readSnowSession().mode === 'off' || readManual().atmosphere.kind === 'off') {
		setManualAtmosphere({ kind: 'auto' });
		enableEnvironmentForManual();
	}
	setGlassEnabled(true);
}

export function environmentStatusLines(
	reducedMotion: boolean,
	documentHidden: boolean,
	now = Date.now()
) {
	const manual = readManual();
	const weather = readSnowSession().weather;
	const fresh = observationIsFresh(now);
	const channels = resolveChannels({
		manual: manual.atmosphere,
		glass: manual.glass,
		weather,
		fresh,
		mobile: false
	});
	return environmentStatus({
		preference: readEnvironmentPreference(),
		manual,
		weather,
		fresh,
		ageMs: observationAge(now),
		motion: snowMotionLabel(reducedMotion, documentHidden),
		scene: channels.scene
	});
}

function releaseChannel(channel: 'rain' | 'heat' | 'fog' | 'storm') {
	const current = readManual().atmosphere;
	if (!channelIsActive(current, channel)) return;
	setManualAtmosphere({ kind: 'clear' });
	enableEnvironmentForManual();
}

function channelIsActive(
	current: ManualAtmosphere,
	channel: 'rain' | 'heat' | 'fog' | 'storm'
): boolean {
	if (current.kind === 'auto' || current.kind === channel) return true;
	return channel === 'rain' && current.kind === 'storm';
}
