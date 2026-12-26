import type { CallToolResult } from "@modelcontextprotocol/server";

/**
 * The one shape every tool error uses: isError plus a message that says what went
 * wrong AND what the model should do next. Errors carry no structuredContent,
 * because a tool's outputSchema describes successful results only.
 */
export function toolError(text: string): CallToolResult {
	return { isError: true, content: [{ type: "text", text }] };
}

/**
 * Wraps a tool handler so an UNEXPECTED failure (KV or D1 unreachable, a stored note we
 * can't parse) never reaches the model as a raw error message. Without this, the SDK
 * returns error.message word for word, which tells the model nothing useful and can
 * leak internal details into the chat. Expected problems (not found, bad cursor) are
 * handled inside each tool with toolError(); this is the safety net for the rest.
 */
export function withErrorHandling<Args extends unknown[]>(
	toolName: string,
	handler: (...args: Args) => Promise<CallToolResult>,
): (...args: Args) => Promise<CallToolResult> {
	return async (...args) => {
		try {
			return await handler(...args);
		} catch (error) {
			// The details go to the Worker's logs, where you can read them; the chat never sees them.
			console.error(`[${toolName}] unexpected error`, error);
			return toolError(
				"The saved data couldn't be reached just now. This is a temporary server problem, not a problem with your request. Try again in a moment.",
			);
		}
	};
}
