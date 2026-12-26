import { env } from "cloudflare:workers";
import { z } from "zod";
import { type Caller, userPrefix } from "../auth/caller.ts";

// One schema per field, shared by every notes tool, so the rules can't drift apart.
export const NoteId = z
	.string()
	.regex(/^n\d{13}[a-z0-9]{6}$/, "A note ID looks like n8264712345678ab12cd. Use list_notes to find one.")
	.describe("The note's ID, exactly as list_notes or create_note returned it, for example \"n8264712345678ab12cd\".");

export const NoteCategory = z
	.enum(["call", "meeting", "follow_up", "general"])
	.describe("What kind of note this is: a phone call, a meeting, a follow-up to do, or general.");

export const NoteTitle = z
	.string()
	.trim()
	.min(1)
	.max(120, "Keep the title to 120 characters or fewer, and put the details in body.")
	.describe("A short title, for example \"Call with Ali at Karachi Foods\".");

export const NoteBody = z
	.string()
	.trim()
	.min(1)
	.max(5000, "A note's text can be up to 5,000 characters. Split longer text into several notes.")
	.describe("The full text of the note.");

export const Note = z.object({
	id: NoteId,
	title: NoteTitle,
	body: NoteBody,
	category: NoteCategory,
	createdAt: z.string().describe("When the note was created, as an ISO 8601 timestamp."),
});
export type Note = z.infer<typeof Note>;

// What list_notes shows for each note: no body, so a page of results stays small.
export const NoteSummary = Note.omit({ body: true });
export type NoteSummary = z.infer<typeof NoteSummary>;

// KV lists keys in alphabetical order. Counting the time DOWN from a far-future number
// makes a newer note's ID sort first, so list_notes returns newest first for free.
// The random tail keeps two notes made in the same millisecond apart.
const FAR_FUTURE_MS = 9_999_999_999_999;
export function newNoteId(now = Date.now()): string {
	const reversed = String(FAR_FUTURE_MS - now).padStart(13, "0");
	const random = crypto.randomUUID().replace(/-/g, "").slice(0, 6);
	return `n${reversed}${random}`;
}

/**
 * One person's notes in one company. This is the only way to reach the notes in KV, and it can't be
 * made without a verified caller, so no tool can forget to say whose notes it wants.
 */
export type NotesStore = ReturnType<typeof notesFor>;

export function notesFor(caller: Caller) {
	const prefix = `${userPrefix(caller)}note:`; // org:<orgId>:user:<userId>:note:
	const keyFor = (id: string) => prefix + id;

	return {
		async save(note: Note): Promise<void> {
			const summary: NoteSummary = { id: note.id, title: note.title, category: note.category, createdAt: note.createdAt };
			// The summary also goes in the key's metadata (max 1 KB), so listing needs no extra reads.
			await env.NOTES.put(keyFor(note.id), JSON.stringify(note), { metadata: summary });
		},

		/** Someone else's note ID gives null, the same as an ID that doesn't exist: the key is looked up under THIS person. */
		async read(id: string): Promise<Note | null> {
			const raw = await env.NOTES.get(keyFor(id), "json");
			return raw === null ? null : Note.parse(raw);
		},

		async remove(id: string): Promise<void> {
			await env.NOTES.delete(keyFor(id));
		},

		async listSummaries(limit: number, cursor?: string): Promise<{ notes: NoteSummary[]; nextCursor: string | null }> {
			const page = await env.NOTES.list<NoteSummary>({ prefix, limit, cursor });
			// The cursor comes from the model, so check every key again rather than trust where it points.
			const notes = page.keys.flatMap((key) => (key.name.startsWith(prefix) && key.metadata ? [key.metadata] : []));
			return { notes, nextCursor: page.list_complete ? null : page.cursor };
		},
	};
}
