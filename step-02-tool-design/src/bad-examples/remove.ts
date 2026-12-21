/**
 * DELIBERATELY BAD: for comparison only. Never registered on the server.
 *
 * This is delete_note written the way many first drafts look. It works, in the sense
 * that it deletes things, but a model will pick it wrongly, call it wrongly and be told
 * it succeeded when it didn't. See TOOL-COMPARISON.md and test/bad-vs-good.test.ts.
 * The good version is src/tools/delete-note.ts.
 */
import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export function registerBadRemove(server: McpServer): void {
	server.registerTool(
		// BAD: "remove" what? No noun, so it matches nothing a user says about notes.
		"remove",
		{
			// BAD: no title, no description. The model has only the name to go on.
			// BAD: any string at all, even "" or a paragraph, with no .describe().
			inputSchema: z.object({ id: z.string() }),
			// BAD: no annotations, so the host must assume the worst about every call.
		},
		async ({ id }) => {
			// BAD: KV's delete() succeeds even when the key doesn't exist, and errors are left
			// to throw, so raw KV messages would reach the chat.
			await env.NOTES.delete(`note:${id}`);
			// BAD: a bare "ok" with no ID or title, and no structured content. It is said even
			// when nothing was deleted.
			return { content: [{ type: "text", text: "ok" }] };
		},
	);
}
