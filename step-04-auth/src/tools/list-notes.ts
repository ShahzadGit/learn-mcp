import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type NotesStore, NoteSummary } from "../notes/store.ts";
import { toolError, withErrorHandling } from "./errors.ts";

const BAD_CURSOR =
	"That cursor didn't match any page of notes. It may be mistyped or out of date. Call list_notes without a cursor to start again from the newest note.";

const ListNotesInput = z.object({
	limit: z
		.number()
		.int("limit must be a whole number from 1 to 50.")
		.min(1, "limit must be a whole number from 1 to 50.")
		.max(50, "limit must be a whole number from 1 to 50.")
		.default(20)
		.describe("How many notes to return, from 1 to 50. Defaults to 20."),
	cursor: z
		.string()
		.min(1)
		.max(1024)
		.optional()
		.describe("The nextCursor from a previous list_notes result, to get the next page. Leave it out for the first page."),
});

const ListNotesOutput = z.object({
	notes: z.array(NoteSummary).describe("This page of notes, newest first, without their text."),
	nextCursor: z
		.string()
		.nullable()
		.describe("Pass this as cursor to get the next page; null when there are no more notes."),
});

export function registerListNotes(server: McpServer, store: NotesStore): void {
	server.registerTool(
		"list_notes",
		{
			title: "List account notes",
			description:
				"Lists the signed-in user's own saved account notes, newest first, as short summaries (ID, title, category, date) without the note text. Use this when the user wants to see, browse or find their notes, or when you need a note's ID. To read one note in full, call get_note with its ID. Returns a nextCursor when there are more notes.",
			inputSchema: ListNotesInput,
			outputSchema: ListNotesOutput,
			// Reads only its own KV: safe to auto-approve and to retry.
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
		},
		withErrorHandling("list_notes", async ({ limit, cursor }) => {
			let output: z.infer<typeof ListNotesOutput>;
			try {
				output = await store.listSummaries(limit, cursor);
			} catch (error) {
				// With a cursor, the likeliest cause is the cursor itself (real KV rejects a bad one).
				if (cursor) return toolError(BAD_CURSOR);
				throw error; // anything else is unexpected: withErrorHandling deals with it
			}
			const { notes, nextCursor } = output;

			// The last page always returns nextCursor: null, so a valid cursor never leads to an
			// empty page. An empty page after a cursor means the cursor was wrong or stale.
			if (cursor && notes.length === 0) return toolError(BAD_CURSOR);

			let text: string;
			if (notes.length === 0) {
				text = "There are no notes yet. Use create_note to save one.";
			} else {
				const lines = notes.map((n) => `- ${n.id} | ${n.title} | ${n.category} | ${n.createdAt}`);
				const more = nextCursor ? `\nMore notes exist: call list_notes again with cursor "${nextCursor}".` : "";
				text = `${notes.length} note(s), newest first:\n${lines.join("\n")}${more}`;
			}
			// The text is for the model and the user; structuredContent is the same data for code (and, later, widgets).
			return { content: [{ type: "text", text }], structuredContent: output };
		}),
	);
}
