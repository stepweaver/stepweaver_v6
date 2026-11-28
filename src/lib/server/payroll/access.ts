export function payrollAccessGranted(options: {
	devMode: boolean;
	accessKey: string | undefined;
	authorization: string | null;
}): boolean {
	if (options.devMode) return true;
	if (!options.accessKey) return false;
	const expected = `Bearer ${options.accessKey}`;
	const supplied = options.authorization ?? '';
	if (supplied.length !== expected.length) return false;
	let mismatch = 0;
	for (let index = 0; index < expected.length; index += 1) {
		mismatch |= expected.charCodeAt(index) ^ supplied.charCodeAt(index);
	}
	return mismatch === 0;
}
