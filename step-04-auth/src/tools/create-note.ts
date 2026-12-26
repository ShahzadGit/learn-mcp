import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { Note, NoteBody, NoteCategory, NoteTitle, newNoteId, type NotesStore } from "../notes/store.ts";
import { withErrorHandling } from "./errors.ts";

const CreateNoteInput = z.object({
	title: NoteTitle,
	body: NoteBody,
	category: NoteCategory.default("general"),
});
const CreateNoteOutput = z.object({ note: Note.describe("The note as saved, including its new ID.") });

export function registerCreateNote(server: McpServer, notes: NotesStore, onNotesChanged: () => void): void {
	server.registerTool(
		"create_note",
		{
			title: "Create an account note",
			description:
				"Saves a new account note that only the signed-in user can see, for example about a call, a meeting or a follow-up with a customer. Use this when the user asks to save, record, write down or remember something as a note. Returns the new note's ID. Not for changing an existing note.",
			inputSchema: CreateNoteInput,
			outputSchema: CreateNoteOutput,
			// Writes data but destroys nothing. Not idempotent: calling it twice saves two notes.
			annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
		},
		withErrorHandling("create_note", async ({ title, body, category }) => {
			const note: Note = { id: newNoteId(), title, body, category, createdAt: new Date().toISOString() };
			await notes.save(note);
			onNotesChanged(); // only after the save worked: there is a new resource to list
			return {
				content: [{ type: "text", text: `Saved note "${note.title}" with ID ${note.id}.` }],
				structuredContent: { note },
			};
		}),
	);
}
