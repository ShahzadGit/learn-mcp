import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server.ts";

// Created ONCE, when the Worker starts. This is safe because the handler holds no
// request data: it only knows how to answer MCP over Streamable HTTP and which
// factory to call. The per-request McpServer is built inside createServer().
const mcpHandler = createMcpHandler(createServer, { route: "/mcp" });

export default {
	fetch(request, env, ctx): Promise<Response> | Response {
		const url = new URL(request.url);

		// The MCP endpoint. Everything else on this Worker is "not found".
		if (url.pathname === "/mcp") {
			return mcpHandler(request, env, ctx);
		}
		return new Response("Not found. The MCP endpoint is /mcp.", { status: 404 });
	},
} satisfies ExportedHandler;
