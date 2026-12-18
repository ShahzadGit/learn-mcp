import { McpServer } from "@modelcontextprotocol/server";
import { registerGetTime } from "./tools/get-time.ts";
import { registerGreet } from "./tools/greet.ts";

/**
 * The server factory. The MCP handler calls this once for EVERY request, so each
 * request gets its own McpServer, used for that one request and then thrown away.
 * That is what keeps the server stateless: two users calling at the same moment
 * never share a server object, so one can't see the other's request.
 */
export function createServer(): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-01",
		version: "0.1.0",
	});

	// Registered on this request's server only. Next request, a new server, registered again.
	registerGreet(server);
	registerGetTime(server);

	return server;
}
