import { exports } from "cloudflare:workers";
import { tokenFor } from "./tokens.ts";

export type ToolResult = { isError?: boolean; content: { text: string }[]; structuredContent?: any }; // any: each test reads a different result shape

/** One person's connection to the server, for one company, through the real /mcp endpoint and its token check. */
export async function connect(userId: string, orgId: string) {
	const token = await tokenFor(userId, orgId);
	const rpc = async (method: string, params: Record<string, unknown> = {}): Promise<any> => {
		const response = await exports.default.fetch(
			new Request("http://localhost/mcp", {
				method: "POST",
				headers: { Host: "localhost", Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
				body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
			}),
		);
		// The reply may be plain JSON or a one-event stream ("data: {...}").
		const body = await response.text();
		const message = JSON.parse(body.startsWith("{") ? body : body.split("\n").find((line) => line.startsWith("data: "))!.slice(6));
		if (!message.result) throw new Error(`Expected a result, got: ${body}`);
		return message.result;
	};
	return { rpc, call: (name: string, args: Record<string, unknown> = {}): Promise<ToolResult> => rpc("tools/call", { name, arguments: args }) };
}
export type Connection = Awaited<ReturnType<typeof connect>>;
