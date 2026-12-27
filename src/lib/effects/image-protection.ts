// Discourage casual image copying without disabling text selection or navigation.
export function installImageProtection(): () => void {
	function preventImageAction(event: Event) {
		if (event.target instanceof HTMLImageElement) event.preventDefault();
	}

	document.addEventListener('contextmenu', preventImageAction, { capture: true });
	document.addEventListener('dragstart', preventImageAction, { capture: true });

	return () => {
		document.removeEventListener('contextmenu', preventImageAction, { capture: true });
		document.removeEventListener('dragstart', preventImageAction, { capture: true });
	};
}
