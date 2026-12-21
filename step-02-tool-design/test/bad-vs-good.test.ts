import { exports } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { describe, expect, it } from "vite-plus/test";
import { registerBadRemove } from "../src/bad-examples/remove.ts";

type ToolResult = { isError?: boolean; content: { type: string; text: string }[]; structuredContent?: unknown };
type ToolInfo = {
	name: string;
	title?: string;
	description?: string;
	annotations?: Record<string, unknown>;
	inputSchema: { properties?: Record<string, { description?: string; pattern?: string }> };
};

// The bad tool lives on a throwaway server that exists only inside this test,
// so it never appears in Claude or ChatGPT.
const badHandler = createMcpHandler(() => {
	const server = new McpServer({ name: "bad-example", version: "0.0.0" });
	registerBadRemove(server);
	return server;
});

type Send = (request: Request) => Promise<Response>;
const sendToBad: Send = (request) => badHandler.fetch(request);
const sendToGood: Send = (request) => exports.default.fetch(request);

async function rpc<T>(send: Send, method: string, params: Record<string, unknown>): Promise<T> {
	const response = await send(
		new Request("http://localhost/mcp", {
			method: "POST",
			headers: { Host: "localhost", "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
		}),
	);
	const body = await response.text();
	const json = body.startsWith("{")
		? body
		: body.split("\n").find((line) => line.startsWith("data: "))?.slice("data: ".length);
	if (!json) throw new Error(`No JSON-RPC message in response: ${body}`);
	const message = JSON.parse(json) as { result?: T };
	if (!message.result) throw new Error(`Expected a result, got: ${json}`);
	return message.result;
}

const call = (send: Send, name: string, args: Record<string, unknown>) =>
	rpc<ToolResult>(send, "tools/call", { name, arguments: args });
const listed = async (send: Send, name: string) =>
	(await rpc<{ tools: ToolInfo[] }>(send, "tools/list", {})).tools.find((t) => t.name === name)!;
const textOf = (result: ToolResult) => result.content.map((c) => c.text).join("\n");

const MADE_UP_ID = "n8264712345678ab12cd"; // the right format, but no such note

describe("what the model sees: bad remove vs good delete_note", () => {
	it("the bad tool gives the model nothing to choose by", async () => {
		const bad = await listed(sendToBad, "remove");
		expect(bad.title).toBeUndefined();
		expect(bad.description).toBeUndefined();
		expect(bad.annotations).toBeUndefined(); // the host must assume the worst
		expect(bad.inputSchema.properties?.id?.description).toBeUndefined();
		expect(bad.inputSchema.properties?.id?.pattern).toBeUndefined();

		const good = await listed(sendToGood, "delete_note");
		expect(good.description).toContain("Permanently deletes one account note");
		expect(good.annotations).toMatchObject({ destructiveHint: true });
		expect(good.inputSchema.properties?.id?.pattern).toBeDefined();
	});

	it("the bad tool says 'ok' when nothing was deleted; the good one says what to do", async () => {
		const bad = await call(sendToBad, "remove", { id: MADE_UP_ID });
		expect(bad.isError).toBeFalsy();
		expect(textOf(bad)).toBe("ok"); // a silent lie: there was no such note

		const good = await call(sendToGood, "delete_note", { id: MADE_UP_ID });
		expect(good.isError).toBe(true);
		expect(textOf(good)).toContain("nothing was deleted");
		expect(textOf(good)).toContain("list_notes");
	});

	it("the bad tool accepts an empty ID; the good one refuses it before any code runs", async () => {
		expect((await call(sendToBad, "remove", { id: "" })).isError).toBeFalsy();
		expect((await call(sendToGood, "delete_note", { id: "" })).isError).toBe(true);
	});

	it("after a real delete, only the good tool tells the model which note went", async () => {
		const created = await call(sendToGood, "create_note", { title: "Visit Lahore Mart", body: "Tuesday." });
		const id = (created.structuredContent as { note: { id: string } }).note.id;

		const good = await call(sendToGood, "delete_note", { id });
		expect(good.structuredContent).toEqual({ deleted: { id, title: "Visit Lahore Mart" } });

		const again = await call(sendToGood, "create_note", { title: "Visit Lahore Mart", body: "Tuesday." });
		const againId = (again.structuredContent as { note: { id: string } }).note.id;
		const bad = await call(sendToBad, "remove", { id: againId });
		expect(textOf(bad)).toBe("ok"); // which note? The model can't tell the user.
		expect(bad.structuredContent).toBeUndefined();
	});
});
