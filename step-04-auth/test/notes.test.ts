import { exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { applyMigration } from "./auth-db.ts";
import { addMember, tokenFor } from "./tokens.ts";
import { warmUp } from "./warm-up.ts";

let token = "";

type Note = { id: string; title: string; body: string; category: string; createdAt: string };
type Summary = Omit<Note, "body">;
type ToolResult = {
	isError?: boolean;
	content: { type: string; text: string }[];
	structuredContent?: { note?: Note; notes?: Summary[]; nextCursor?: string | null; deleted?: { id: string; title: string } };
};
type ToolInfo = {
	name: string;
	outputSchema?: object;
	annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
};

// Sends one MCP JSON-RPC request straight to the Worker's fetch handler (no network) and
// returns its result. NOTES here is Cloudflare's local simulated KV, not your real one.
async function rpc<T>(id: number, method: string, params: Record<string, unknown>): Promise<T> {
	const response = await exports.default.fetch(
		new Request("http://localhost/mcp", {
			method: "POST",
			headers: {
				// The MCP handler checks Host against an allow-list (localhost, workers.dev) to block DNS rebinding.
				Host: "localhost",
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json",
				Accept: "application/json, text/event-stream",
			},
			body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
		}),
	);
	expect(response.status).toBe(200);

	// The reply may be plain JSON or a one-event stream ("data: {...}"); read either.
	const body = await response.text();
	const json = body.startsWith("{")
		? body
		: body.split("\n").find((line) => line.startsWith("data: "))?.slice("data: ".length);
	if (!json) throw new Error(`No JSON-RPC message in response: ${body}`);
	const message = JSON.parse(json) as { result?: T; error?: unknown };
	if (!message.result) throw new Error(`Expected a result, got: ${json}`);
	return message.result;
}

const callTool = (id: number, name: string, args: Record<string, unknown>) =>
	rpc<ToolResult>(id, "tools/call", { name, arguments: args });
const textOf = (result: ToolResult) => result.content.map((c) => c.text).join("\n");

beforeAll(async () => {
	await Promise.all([applyMigration(), warmUp()]);
	await addMember("ali", "karachi-foods", "member");
	token = await tokenFor("ali", "karachi-foods");
});

describe("notes tools", () => {
	it("creates, lists, gets and deletes a note, with structured content each time", async () => {
		const created = await callTool(1, "create_note", {
			title: "Call with Ali at Karachi Foods",
			body: "Wants a price list on Friday.",
			category: "call",
		});
		expect(created.isError).toBeFalsy();
		const id = created.structuredContent?.note?.id;
		expect(id).toMatch(/^n\d{13}[a-z0-9]{6}$/);
		expect(textOf(created)).toContain(id!); // the text summary names the ID too

		const listed = await callTool(2, "list_notes", {});
		const summary = listed.structuredContent?.notes?.find((n) => n.id === id);
		expect(summary).toMatchObject({ title: "Call with Ali at Karachi Foods", category: "call" });
		expect(summary).not.toHaveProperty("body"); // summaries only, no body

		const got = await callTool(3, "get_note", { id });
		expect(got.structuredContent?.note?.body).toBe("Wants a price list on Friday.");

		const deleted = await callTool(4, "delete_note", { id });
		expect(deleted.structuredContent?.deleted).toEqual({ id, title: "Call with Ali at Karachi Foods" });

		const gone = await callTool(5, "get_note", { id });
		expect(gone.isError).toBe(true);
		expect(gone.structuredContent).toBeUndefined();
		expect(textOf(gone)).toContain("list_notes"); // the error says what to do next
	});

	it("lists the newest note first", async () => {
		const first = (await callTool(1, "create_note", { title: "Older", body: "one" })).structuredContent?.note?.id;
		await new Promise((resolve) => setTimeout(resolve, 5)); // a later millisecond
		const second = (await callTool(2, "create_note", { title: "Newer", body: "two" })).structuredContent?.note?.id;

		const ids = (await callTool(3, "list_notes", { limit: 50 })).structuredContent?.notes?.map((n) => n.id) ?? [];
		expect(ids.indexOf(second!)).toBeLessThan(ids.indexOf(first!));
	});

	it("refuses an ID in the wrong format before the handler runs", async () => {
		const result = await callTool(1, "get_note", { id: "note-1" });
		expect(result.isError).toBe(true);
	});

	it("refuses a category outside the enum", async () => {
		const result = await callTool(1, "create_note", { title: "x", body: "y", category: "urgent" });
		expect(result.isError).toBe(true);
	});

	it("says how to recover from a made-up cursor instead of claiming the list is finished", async () => {
		const result = await callTool(1, "list_notes", { cursor: "not-a-real-cursor" });
		expect(result.isError).toBe(true);
		expect(textOf(result)).toContain("without a cursor");
	});

	it("explains a too-long title in words the model can act on", async () => {
		const result = await callTool(1, "create_note", { title: "x".repeat(200), body: "y" });
		expect(result.isError).toBe(true);
		expect(textOf(result)).toContain("put the details in body");
	});

	it("gives 20 notes created at once 20 different IDs (stateless, no shared memory)", async () => {
		const results = await Promise.all(
			Array.from({ length: 20 }, (_, i) => callTool(i + 1, "create_note", { title: `Note ${i}`, body: "same time" })),
		);
		const ids = new Set(results.map((r) => r.structuredContent?.note?.id));
		expect(ids.size).toBe(20);
	});

	it("lists every tool with an output schema and the right annotations", async () => {
		const { tools } = await rpc<{ tools: ToolInfo[] }>(1, "tools/list", {});
		const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
		expect(Object.keys(byName).sort()).toEqual(["create_note", "delete_note", "get_note", "list_company_members", "list_notes"]);
		for (const tool of tools) expect(tool.outputSchema).toBeDefined();

		expect(byName.list_notes.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
		expect(byName.get_note.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
		expect(byName.create_note.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false, idempotentHint: false });
		expect(byName.delete_note.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
	});

	it("returns 404 for anything other than /mcp", async () => {
		const response = await exports.default.fetch("http://localhost/");
		expect(response.status).toBe(404);
	});
});
