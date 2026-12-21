import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import WritingSection from './WritingSection.svelte';
import type { HomeWritingView } from '$lib/writing/entries';

function renderWriting(writing: HomeWritingView, pending = false) {
	return render(WritingSection, { props: { writing, pending } }).body;
}

describe('homepage writing section', () => {
	it.each([
		['unconfigured', false, 'Writing is not connected in this environment.'],
		['unavailable', true, 'Loading recent writing…'],
		['unavailable', false, 'Writing is temporarily unavailable.'],
		['ok', false, 'No published notes yet.']
	] as const)('keeps the section visible when %s (pending: %s)', (status, pending, notice) => {
		const html = renderWriting({ status, lead: null, recent: [] }, pending);
		expect(html).toContain('id="home-writing-heading"');
		expect(html).toContain('href="/writing"');
		expect(html).toContain(notice);
		expect(html).not.toContain('class="lead');
	});

	it('renders the featured story and recent cards with a connected catalog', () => {
		const html = renderWriting({
			status: 'ok',
			lead: { slug: 'featured-note', title: 'Featured note', summary: 'Lead summary', cover: '' },
			recent: [{ slug: 'recent-note', title: 'Recent note', summary: 'Recent summary', cover: '' }]
		});
		expect(html).toContain('id="home-writing-heading"');
		expect(html).toContain('href="/writing/featured-note"');
		expect(html).toContain('href="/writing/recent-note"');
		expect(html).not.toContain('role="status"');
	});
});
