import {
	NotionIncompleteError,
	NotionRequestError,
	type NotionFetcher
} from '$lib/server/writing/notion';

const NOTION_VERSION = '2025-09-03';
/** Notion rich_text text.content max; keep one block. */
export const PRIVATE_NOTE_MAX = 2_000;

export type PrivateNoteWriteResult = { ok: true } | { ok: false; error: string };

function hasControl(value: string): boolean {
	for (let index = 0; index < value.length; index += 1) {
		const code = value.charCodeAt(index);
		if (code < 32 && code !== 9 && code !== 10 && code !== 13) return true;
	}
	return false;
}

/** Notion page ids are UUID hex, with or without hyphens. */
export function notionPageId(value: string): string | null {
	const trimmed = value.trim();
	const compact = trimmed.replace(/-/g, '');
	if (!/^[a-f0-9]{32}$/i.test(compact)) return null;
	return trimmed;
}

export function parsePrivateNoteForm(fields: {
	pageId: string;
	note: string;
	week?: string;
}): { ok: true; pageId: string; note: string; week: string | null } | { ok: false; error: string } {
	const pageId = notionPageId(fields.pageId);
	if (!pageId) return { ok: false, error: 'That tour row could not be identified.' };
	const note = fields.note;
	if (note.length > PRIVATE_NOTE_MAX) {
		return { ok: false, error: `Private notes are limited to ${PRIVATE_NOTE_MAX} characters.` };
	}
	if (hasControl(note)) {
		return { ok: false, error: 'Private notes cannot include control characters.' };
	}
	const weekRaw = fields.week?.trim() ?? '';
	const week = /^\d{4}-\d{2}-\d{2}$/.test(weekRaw) ? weekRaw : null;
	return { ok: true, pageId, note, week };
}

function richText(content: string) {
	return content ? [{ type: 'text', text: { content } }] : [];
}

function dataSourceIds(body: unknown): string[] {
	if (!body || typeof body !== 'object') return [];
	const sources = (body as { data_sources?: unknown }).data_sources;
	if (!Array.isArray(sources)) return [];
	const ids: string[] = [];
	for (const source of sources) {
		if (!source || typeof source !== 'object') continue;
		const id = (source as { id?: unknown }).id;
		if (typeof id === 'string' && id) ids.push(id);
	}
	return ids;
}

function pageBelongsToDatabase(
	page: unknown,
	databaseId: string,
	allowedDataSources: readonly string[]
): boolean {
	if (!page || typeof page !== 'object') return false;
	const parent = (page as { parent?: unknown }).parent;
	if (!parent || typeof parent !== 'object') return false;
	const typed = parent as { type?: unknown; database_id?: unknown; data_source_id?: unknown };
	if (typed.type === 'database_id' && typed.database_id === databaseId) return true;
	if (
		typed.type === 'data_source_id' &&
		typeof typed.data_source_id === 'string' &&
		allowedDataSources.includes(typed.data_source_id)
	) {
		return true;
	}
	return false;
}

/**
 * Patches `Private Note` on an existing Carrier's Log page.
 * Does not create a row, change clock rings, or alter pay math.
 */
export async function updatePrivateNote(options: {
	fetcher: NotionFetcher;
	apiKey: string;
	databaseId: string;
	fields: { pageId: string; note: string; week?: string };
}): Promise<PrivateNoteWriteResult> {
	const parsed = parsePrivateNoteForm(options.fields);
	if (!parsed.ok) return parsed;
	try {
		const schemaResponse = await options.fetcher(
			`https://api.notion.com/v1/databases/${options.databaseId}`,
			{
				headers: {
					Authorization: `Bearer ${options.apiKey}`,
					'Notion-Version': NOTION_VERSION
				}
			}
		);
		if (!schemaResponse.ok) {
			return { ok: false, error: "The Carrier's Log could not be read. The note was not saved." };
		}
		const allowedDataSources = dataSourceIds(await schemaResponse.json());
		const retrieved = await options.fetcher(`https://api.notion.com/v1/pages/${parsed.pageId}`, {
			headers: {
				Authorization: `Bearer ${options.apiKey}`,
				'Notion-Version': NOTION_VERSION
			}
		});
		if (!retrieved.ok) {
			return { ok: false, error: 'That tour row could not be read. The note was not saved.' };
		}
		const page = await retrieved.json();
		if (!pageBelongsToDatabase(page, options.databaseId, allowedDataSources)) {
			return {
				ok: false,
				error: "That tour row is outside the Carrier's Log. The note was not saved."
			};
		}
		const patched = await options.fetcher(`https://api.notion.com/v1/pages/${parsed.pageId}`, {
			method: 'PATCH',
			headers: {
				Authorization: `Bearer ${options.apiKey}`,
				'Notion-Version': NOTION_VERSION,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({
				properties: {
					'Private Note': { rich_text: richText(parsed.note) }
				}
			})
		});
		if (!patched.ok || patched.status >= 300) {
			return {
				ok: false,
				error: 'The private note was not saved. Existing rings were not changed.'
			};
		}
		return { ok: true };
	} catch (error) {
		if (error instanceof NotionRequestError) console.error(error.operation, error.status);
		else if (error instanceof NotionIncompleteError) console.error(error.operation);
		else console.error('payroll-private-note');
		return { ok: false, error: 'The private note was not saved. Existing rings were not changed.' };
	}
}
