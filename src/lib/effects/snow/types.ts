/** Terminal actions and the weather fields the environment actually reads. */
export type SnowAction = 'moderate' | 'light' | 'heavy' | 'blizzard' | 'off' | 'auto' | 'clear';

export type SnowMode = Exclude<SnowAction, 'clear'>;

export type SnowWeather = {
	condition: string;
	tempF: number | null;
	windMph: number | null;
	/** Degrees the wind comes from. Missing when the report has no direction. */
	windDeg: number | null;
	/** Relative humidity, 0–100. Omitted on older readings. */
	humidity?: number | null;
};

export type SnowForces = {
	spawnPerSecond: number;
	/** Added to each flake's own drift. Positive moves toward the right of the viewport. */
	windX: number;
	meltPerSecond: number;
};

export type SnowSessionSnapshot = {
	mode: SnowMode;
	clearGeneration: number;
	weather: SnowWeather | null;
};
