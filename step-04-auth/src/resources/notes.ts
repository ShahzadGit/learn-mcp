import { type McpServer, ProtocolError, ProtocolErrorCode, ResourceNotFoundError, ResourceTemplate } from "@modelcontextprotocol/server";
import { NoteId, type NotesStore } from "../notes/store.ts";

// The SDK's built-in resources/list has no paging: it ignores the client's cursor. So we show
// the newest notes only. Older ones can still be read by URI, or found with list_notes.
export const MAX_LISTED_NOTES = 50;

export const noteUri = (id: string) => `note://${id}`;

/**
 * The resource version of withErrorHandling. A tool reports a problem inside its result, where
 * the model can read it. A resource has no isError, so a problem is a JSON-RPC error instead.
 */
async function withSafeErrors<T>(what: string, action: () => Promise<T>): Promise<T> {
	try {
		return await action();
	} catch (error) {
		if (error instanceof ProtocolError) throw error; // one we chose on purpose, such as "not found"
		console.error(`[${what}] unexpected error`, error);
		throw new ProtocolError(ProtocolErrorCode.InternalError, "The notes store couldn't be reached just now. Try again in a moment.");
	}
}

export function registerNoteResources(server: McpServer, store: NotesStore): void {
	server.registerResource(
		"note",
		new ResourceTemplate("note://{id}", {
			// Answers resources/list: the notes a person can choose from in the app's attach menu.
			list: () =>
				withSafeErrors("resources/list", async () => {
					const { notes } = await store.listSummaries(MAX_LISTED_NOTES);
					return {
						resources: notes.map((note) => ({
							uri: noteUri(note.id),
							name: note.id,
							title: note.title,
							description: `Account note (${note.category}), created ${note.createdAt}`,
							annotations: { lastModified: note.createdAt }, // notes are never edited
						})),
					};
				}),
		}),
		{
			title: "Account note",
			description: "The full text of one account note, by its ID.",
			// Plain text, never HTML: a note is untrusted text that somebody typed.
			mimeType: "text/plain",
		},
		// Answers resources/read for any URI that matches the template.
		(uri, { id }) =>
			withSafeErrors("resources/read", async () => {
				// The URI comes from the client, so check the ID before it is used as a KV key.
				const parsed = NoteId.safeParse(id);
				const note = parsed.success ? await store.read(parsed.data) : null;
				if (!note) throw new ResourceNotFoundError(uri.href);
				return { contents: [{ uri: uri.href, mimeType: "text/plain", text: note.body }] };
			}),
	);
}
