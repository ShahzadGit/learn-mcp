import { createMcpHandler } from "agents/mcp/server";
import { callerFrom } from "./auth/caller.ts";
import { createServer } from "./server.ts";

/**
 * One MCP handler for everyone. It holds nothing about any person: the caller is read from the verified
 * token on every request. (Step 4 needed one per person to send "your notes changed". Nothing here sends messages.)
 */
export const mcpHandler = createMcpHandler(({ authInfo }) => createServer(callerFrom(authInfo)), { route: "/mcp" });
