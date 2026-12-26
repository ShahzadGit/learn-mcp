import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { NoteId, NoteTitle, type NotesStore } from "../notes/store.ts";
import { toolError, withErrorHandling } from "./errors.ts";

const DeleteNoteInput = z.object({ id: NoteId });
const DeleteNoteOutput = z.object({
	deleted: z.object({ id: NoteId, title: NoteTitle }).describe("The note that was deleted."),
});

export function registerDeleteNote(server: McpServer, notes: NotesStore, onNotesChanged: () => void): void {
	server.registerTool(
		"delete_note",
		{
			title: "Delete an account note",
			description:
				"Permanently deletes one of the signed-in user's own account notes by its ID. Use this only when the user asks to delete or remove a particular note. It can't be undone. If you don't have the note's ID, call list_notes first.",
			inputSchema: DeleteNoteInput,
			outputSchema: DeleteNoteOutput,
			// destructiveHint tells the host to ask the user first. Idempotent: deleting the same
			// note again changes nothing more (it just returns "not found").
			annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
		},
		withErrorHandling("delete_note", async ({ id }) => {
			// Read first, so a wrong ID gets a clear error instead of a silent "deleted".
			const note = await notes.read(id);
			if (!note) {
				return toolError(`No note has the ID ${id}, so nothing was deleted. Call list_notes to find the right ID.`);
			}
			await notes.remove(id);
			onNotesChanged(); // only after a real delete: "not found" returned above
			return {
				content: [{ type: "text", text: `Deleted note "${note.title}" (ID ${id}).` }],
				structuredContent: { deleted: { id, title: note.title } },
			};
		}),
	);
}
