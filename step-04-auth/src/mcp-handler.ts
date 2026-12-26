import { createMcpHandler, type StatelessMcpHandler } from "agents/mcp/server";
import { callerFrom, userPrefix } from "./auth/caller.ts";
import type { McpFetch } from "./auth/protect.ts";
import { createServer } from "./server.ts";

/**
 * Builds one MCP handler. It keeps no notes and no request data. All it holds is the list of
 * subscriptions/listen streams open on it, and notify sends to EVERY one of them. That is why
 * each person gets their own handler: "your notes changed" must not reach anybody else.
 */
function newHandler(): StatelessMcpHandler {
	const handler: StatelessMcpHandler = createMcpHandler(
		// Runs for every request. The caller is read here each time, not stored with the handler,
		// so a changed role counts from the next request.
		({ authInfo }) =>
			createServer({ caller: callerFrom(authInfo), onNotesChanged: () => handler.notify.resourcesChanged() }),
		{ route: "/mcp" },
	);
	return handler;
}

// Only in this running copy of the Worker, and safe to lose: a dropped handler costs its owner a
// "list changed" hint, never a note. The limit stops it growing without end.
const MAX_HANDLERS = 1000;
const handlers = new Map<string, StatelessMcpHandler>();

function handlerFor(key: string): StatelessMcpHandler {
	let handler = handlers.get(key);
	if (!handler) {
		if (handlers.size >= MAX_HANDLERS) handlers.delete(handlers.keys().next().value!); // the oldest
		handler = newHandler();
		handlers.set(key, handler);
	}
	return handler;
}

export const mcpHandler: McpFetch = {
	fetch(request, options) {
		// No authInfo means a browser's OPTIONS check, the one thing protect.ts lets through without a token.
		const key = options?.authInfo ? userPrefix(callerFrom(options.authInfo)) : "signed-out";
		return handlerFor(key).fetch(request, options);
	},
};
