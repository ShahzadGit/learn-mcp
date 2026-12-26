import { McpServer } from "@modelcontextprotocol/server";
import type { Caller } from "./auth/caller.ts";
import { notesFor } from "./notes/store.ts";
import { registerSummarizeNotes } from "./prompts/summarize-notes.ts";
import { registerNoteResources } from "./resources/notes.ts";
import { registerCreateNote } from "./tools/create-note.ts";
import { registerDeleteNote } from "./tools/delete-note.ts";
import { registerGetNote } from "./tools/get-note.ts";
import { registerListCompanyMembers } from "./tools/list-company-members.ts";
import { registerListNotes } from "./tools/list-notes.ts";

export type ServerOptions = {
	/** Who is calling, already verified. Everything below works for this person and company only. */
	caller: Caller;
	/** Called after a note is created or deleted, so clients can be told the resource list changed. */
	onNotesChanged: () => void;
};

/**
 * The server factory. The MCP handler calls this once for EVERY request, so each
 * request gets its own McpServer, used for that one request and then thrown away.
 * Nothing is kept in memory between requests: the notes live in Workers KV.
 */
export function createServer({ caller, onNotesChanged }: ServerOptions): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-04",
		version: "0.4.0",
	});

	const notes = notesFor(caller);

	// Tools: the MODEL decides when to call them. One tool per action.
	registerListNotes(server, notes);
	registerGetNote(server, notes);
	registerCreateNote(server, notes, onNotesChanged);
	registerDeleteNote(server, notes, onNotesChanged);
	registerListCompanyMembers(server, caller);

	// Resources: the APP or USER decides which notes to attach to a chat.
	registerNoteResources(server, notes);

	// Prompts: the USER picks one to start a task.
	registerSummarizeNotes(server);

	return server;
}
