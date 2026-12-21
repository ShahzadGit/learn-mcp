import { McpServer } from "@modelcontextprotocol/server";
import { registerCreateNote } from "./tools/create-note.ts";
import { registerDeleteNote } from "./tools/delete-note.ts";
import { registerGetNote } from "./tools/get-note.ts";
import { registerListNotes } from "./tools/list-notes.ts";

/**
 * The server factory. The MCP handler calls this once for EVERY request, so each
 * request gets its own McpServer, used for that one request and then thrown away.
 * Nothing is kept in memory between requests: the notes live in Workers KV.
 */
export function createServer(): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-02",
		version: "0.2.0",
	});

	// One tool per action: reads and writes are separate, so each gets its own schema.
	registerListNotes(server);
	registerGetNote(server);
	registerCreateNote(server);
	registerDeleteNote(server);

	return server;
}
