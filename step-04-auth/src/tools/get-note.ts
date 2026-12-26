import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { Note, NoteId, type NotesStore } from "../notes/store.ts";
import { toolError, withErrorHandling } from "./errors.ts";

const GetNoteInput = z.object({ id: NoteId });
const GetNoteOutput = z.object({ note: Note });

export function registerGetNote(server: McpServer, notes: NotesStore): void {
	server.registerTool(
		"get_note",
		{
			title: "Get an account note",
			description:
				"Gets one of the signed-in user's own account notes in full (title, category, date and the whole text) by its ID. Use this when the user wants to read or check a particular note. If you don't have the note's ID, call list_notes first.",
			inputSchema: GetNoteInput,
			outputSchema: GetNoteOutput,
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
		},
		withErrorHandling("get_note", async ({ id }) => {
			const note = await notes.read(id);
			if (!note) {
				// Recoverable: tells the model what went wrong and what to do next. Errors carry no structuredContent.
				return toolError(`No note has the ID ${id}. Call list_notes to find the right ID.`);
			}
			return {
				content: [
					{ type: "text", text: `${note.title} (${note.category}, ${note.createdAt}, ID ${note.id})\n\n${note.body}` },
				],
				structuredContent: { note },
			};
		}),
	);
}
