import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";

// Sends one MCP tools/call request straight to the Worker's fetch handler
// (no network, no dev server) and returns the JSON-RPC message it answers with.
async function callTool(id: number, name: string, args: Record<string, unknown>) {
	const response = await exports.default.fetch(
		new Request("http://localhost/mcp", {
			method: "POST",
			headers: {
				// Real clients always send Host. The MCP handler checks it against an allow-list
				// (localhost and workers.dev by default) to block DNS-rebinding attacks, and
				// answers 403 without it, so the test sends it like a real client would.
				Host: "localhost",
				"Content-Type": "application/json",
				Accept: "application/json, text/event-stream",
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id,
				method: "tools/call",
				params: { name, arguments: args },
			}),
		}),
	);
	expect(response.status).toBe(200);

	// The reply may be plain JSON or a one-event stream ("data: {...}"); read either.
	const body = await response.text();
	const json = body.startsWith("{")
		? body
		: body
				.split("\n")
				.find((line) => line.startsWith("data: "))
				?.slice("data: ".length);
	if (!json) throw new Error(`No JSON-RPC message in response: ${body}`);
	return JSON.parse(json) as {
		id: number;
		result: { isError?: boolean; structuredContent?: { greeting?: string } };
	};
}

describe("a stateless server", () => {
	it("keeps 20 concurrent greet calls apart: each reply has its own name", async () => {
		const names = Array.from({ length: 20 }, (_, i) => `User${i + 1}`);

		// Promise.all starts all 20 requests before any of them finishes, so they
		// overlap. If the McpServer (or anything holding request data) were shared
		// at module level, this is where one call would leak into another.
		const replies = await Promise.all(names.map((name, i) => callTool(i + 1, "greet", { name })));

		replies.forEach((reply, i) => {
			expect(reply.id).toBe(i + 1);
			expect(reply.result.isError).toBeFalsy();
			expect(reply.result.structuredContent?.greeting).toBe(
				`Hello, ${names[i]}! Welcome to Stockroom's MCP server.`,
			);
		});
		// 30 s rather than Vitest's default 5 s: starting the Workers runtime and serving 20 calls
		// takes ~4-5 s on this machine, so the default made the test flaky. The limit is about
		// time only; every reply is still checked.
	}, 30_000);

	it("returns 404 for anything other than /mcp", async () => {
		const response = await exports.default.fetch("http://localhost/");
		expect(response.status).toBe(404);
	});
});
