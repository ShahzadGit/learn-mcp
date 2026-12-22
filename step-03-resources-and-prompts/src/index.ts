import { createMcpHandler, type StatelessMcpHandler } from "agents/mcp/server";
import { createServer } from "./server.ts";

// Created ONCE, when the Worker starts. This is safe because the handler holds no
// request data: it only knows how to answer MCP over Streamable HTTP, which factory
// to call, and which subscriptions/listen streams are open. The per-request McpServer
// is built inside createServer().
//
// The McpServer that saves a note is thrown away after its own request, so it can't reach
// other clients. The handler can: notify sends to every listen stream open on this handler,
// in this running copy of the Worker.
const mcpHandler: StatelessMcpHandler = createMcpHandler(
	() => createServer({ onNotesChanged: () => mcpHandler.notify.resourcesChanged() }),
	{ route: "/mcp" },
);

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
