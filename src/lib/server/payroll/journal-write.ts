import {
	NotionIncompleteError,
	NotionRequestError,
	type NotionFetcher
} from '$lib/server/writing/notion';
import { milesField, publishPublicField, weightField } from './entry-write';
import { notionPageId } from './note-write';

const NOTION_VERSION = '2025-09-03';

export type FieldJournalDraft = {
	pageId: string;
	miles: number | null;
	weightLbs: number | null;
	publishPublic: boolean;
	week: string | null;
};

export type FieldJournalWriteResult = { ok: true } | { ok: false; error: string };

/**
 * Validates a Field Journal patch for an existing Carrier's Log page.
 * Empty miles and weight stay null — never coerced to zero.
 */
export function parseFieldJournalForm(fields: {
	pageId: string;
	miles: string;
	weightLbs: string;
	publishPublic: string | undefined;
	week?: string;
}): { ok: true; draft: FieldJournalDraft } | { ok: false; error: string } {
	const pageId = notionPageId(fields.pageId);
	if (!pageId) return { ok: false, error: 'That tour row could not be identified.' };
	const miles = milesField(fields.miles);
	if (!miles.ok) return miles;
	const weight = weightField(fields.weightLbs);
	if (!weight.ok) return weight;
	const weekRaw = fields.week?.trim() ?? '';
	const week = /^\d{4}-\d{2}-\d{2}$/.test(weekRaw) ? weekRaw : null;
	return {
		ok: true,
		draft: {
			pageId,
			miles: miles.miles,
			weightLbs: weight.weightLbs,
			publishPublic: publishPublicField(fields.publishPublic, miles.miles, weight.weightLbs),
			week
		}
	};
}

export function fieldJournalPatchBody(draft: FieldJournalDraft) {
	return {
		properties: {
			'Miles Walked': { number: draft.miles },
			'Weight Lbs': { number: draft.weightLbs },
			'Publish Public': { checkbox: draft.publishPublic }
		}
	};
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
 * Patches Miles Walked, Weight Lbs, and Publish Public on an existing Carrier's Log page.
 * Does not create a row, change clock rings, Amazon delivery, lunch, or Private Note.
 */
export async function updateFieldJournalEntry(options: {
	fetcher: NotionFetcher;
	apiKey: string;
	databaseId: string;
	fields: {
		pageId: string;
		miles: string;
		weightLbs: string;
		publishPublic: string | undefined;
		week?: string;
	};
}): Promise<FieldJournalWriteResult> {
	const parsed = parseFieldJournalForm(options.fields);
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
			return {
				ok: false,
				error: "The Carrier's Log could not be read. Field Journal was not updated."
			};
		}
		const allowedDataSources = dataSourceIds(await schemaResponse.json());
		const retrieved = await options.fetcher(
			`https://api.notion.com/v1/pages/${parsed.draft.pageId}`,
			{
				headers: {
					Authorization: `Bearer ${options.apiKey}`,
					'Notion-Version': NOTION_VERSION
				}
			}
		);
		if (!retrieved.ok) {
			return {
				ok: false,
				error: 'That tour row could not be read. Field Journal was not updated.'
			};
		}
		const page = await retrieved.json();
		if (!pageBelongsToDatabase(page, options.databaseId, allowedDataSources)) {
			return {
				ok: false,
				error: "That tour row is outside the Carrier's Log. Field Journal was not updated."
			};
		}
		const patched = await options.fetcher(
			`https://api.notion.com/v1/pages/${parsed.draft.pageId}`,
			{
				method: 'PATCH',
				headers: {
					Authorization: `Bearer ${options.apiKey}`,
					'Notion-Version': NOTION_VERSION,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify(fieldJournalPatchBody(parsed.draft))
			}
		);
		if (!patched.ok || patched.status >= 300) {
			return {
				ok: false,
				error: 'Field Journal was not updated. Clock rings and private notes were not changed.'
			};
		}
		return { ok: true };
	} catch (error) {
		if (error instanceof NotionRequestError) console.error(error.operation, error.status);
		else if (error instanceof NotionIncompleteError) console.error(error.operation);
		else console.error('payroll-field-journal');
		return {
			ok: false,
			error: 'Field Journal was not updated. Clock rings and private notes were not changed.'
		};
	}
}
