import { McpServer } from "@modelcontextprotocol/server";
import type { Caller } from "./auth/caller.ts";
import { registerAnswerBusinessQuestion } from "./tools/answer-business-question.ts";
import { registerCompareDesigns } from "./tools/compare-designs.ts";
import { registerDescribeSchema } from "./tools/describe-schema.ts";
import { registerListCompanyMembers } from "./tools/list-company-members.ts";

/**
 * The server factory. The MCP handler calls this once for EVERY request, so each request gets its own
 * McpServer, built for the verified caller, used once and thrown away. Nothing is kept in memory.
 */
export function createServer(caller: Caller): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-06",
		version: "0.6.0",
	});

	// Sales data, from Neon. All read-only, and all limited to the caller's company.
	registerDescribeSchema(server, caller);
	registerAnswerBusinessQuestion(server, caller);
	registerCompareDesigns(server, caller);

	// People, from the sign-in database (D1).
	registerListCompanyMembers(server, caller);

	return server;
}
