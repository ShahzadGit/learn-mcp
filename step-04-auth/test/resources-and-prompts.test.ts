import { beforeAll, describe, expect, it } from "vite-plus/test";
import { applyMigration } from "./auth-db.ts";
import { addMember, tokenFor } from "./tokens.ts";
import { warmUp } from "./warm-up.ts";
import worker from "../src/index.ts";
import { newNoteId, notesFor } from "../src/notes/store.ts";
import { MAX_LISTED_NOTES } from "../src/resources/notes.ts";

const VERSION = "2026-07-28";
let token = "";
type Message = { id?: number; method?: string; result?: any; error?: { code: number; message: string; data?: unknown } }; // any: each test reads a different result shape

// Calls the Worker's own fetch directly, not through exports.default as notes.test.ts does. That way the
// listen stream and the calls that write to it share one request context, which the test runtime needs.
async function post(method: string, params: Record<string, unknown>, name?: string): Promise<Response> {
	return worker.fetch(
		new Request("http://localhost/mcp", {
			method: "POST",
			headers: {
				Host: "localhost",
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json",
				Accept: "application/json, text/event-stream",
				"MCP-Protocol-Version": VERSION,
				"Mcp-Method": method,
				...(name ? { "Mcp-Name": name } : {}),
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method,
				params: {
					...params,
					_meta: {
						"io.modelcontextprotocol/protocolVersion": VERSION,
						"io.modelcontextprotocol/clientInfo": { name: "test", version: "1.0.0" },
						"io.modelcontextprotocol/clientCapabilities": {},
					},
				},
			}),
		}),
	);
}

// Reads server-sent events one JSON-RPC message at a time, skipping keep-alive comments.
async function* messages(response: Response): AsyncGenerator<Message> {
	const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
	let buffer = "";
	try {
		while (true) {
			const { value, done } = await reader.read();
			if (done) return;
			buffer += value;
			const lines = buffer.split("\n");
			buffer = lines.pop()!;
			for (const line of lines) if (line.startsWith("data: ")) yield JSON.parse(line.slice(6));
		}
	} finally {
		await reader.cancel(); // closing the stream is how a client ends its subscription
	}
}

async function rpc(method: string, params: Record<string, unknown> = {}, name?: string): Promise<Message> {
	const response = await post(method, params, name);
	if (response.headers.get("Content-Type")?.includes("application/json")) return response.json();
	for await (const message of messages(response)) if (message.id === 1) return message;
	throw new Error("The stream ended without a response");
}
const callTool = (name: string, args: Record<string, unknown>) => rpc("tools/call", { name, arguments: args }, name);
const readUri = (uri: string) => rpc("resources/read", { uri }, uri);
const createNote = async (title: string, body: string) =>
	(await callTool("create_note", { title, body })).result.structuredContent.note.id as string;

beforeAll(async () => {
	await Promise.all([applyMigration(), warmUp()]);
	await addMember("ali", "karachi-foods", "member");
	token = await tokenFor("ali", "karachi-foods");
});

describe("notes as resources", () => {
	it("offers the note://{id} template and declares listChanged", async () => {
		const { result } = await rpc("resources/templates/list");
		expect(result.resourceTemplates).toMatchObject([{ uriTemplate: "note://{id}", mimeType: "text/plain" }]);
		expect((await rpc("server/discover")).result.capabilities.resources).toMatchObject({ listChanged: true });
	});

	it("lists a new note, returns exactly its text, and drops it after a delete", async () => {
		const body = "<b>Wants</b> a price list on Friday.";
		const id = await createNote("Call with Ali", body);
		const uri = `note://${id}`;

		const listed = (await rpc("resources/list")).result.resources.find((r: { uri: string }) => r.uri === uri);
		expect(listed).toMatchObject({ title: "Call with Ali", mimeType: "text/plain" });

		const read = await readUri(uri);
		expect(read.result.contents).toEqual([{ uri, mimeType: "text/plain", text: body }]);
		expect(read.result.cacheScope).toBe("private"); // no shared cache may keep a note
		expect((await rpc("resources/list")).result.cacheScope).toBe("private");

		await callTool("delete_note", { id });
		expect((await readUri(uri)).error).toMatchObject({ code: -32602, data: { uri } });
		const after = (await rpc("resources/list")).result.resources;
		expect(after.some((r: { uri: string }) => r.uri === uri)).toBe(false);
	});

	it.each(["note://n8264712345678ab12cd", "note://not-an-id"])("answers 'not found' for %s", async (uri) => {
		const { error, result } = await readUri(uri);
		expect(result).toBeUndefined(); // the spec forbids an empty contents array here
		expect(error).toMatchObject({ code: -32602, data: { uri } });
	});

	it("lists only the newest notes, while older ones can still be read", async () => {
		const { save } = notesFor({ userId: "ali", orgId: "karachi-foods", role: "member" });
		const start = Date.now() + 60_000; // newer than every note the other tests make
		const ids = Array.from({ length: MAX_LISTED_NOTES + 1 }, (_, i) => newNoteId(start + i));
		await Promise.all(
			ids.map((id) => save({ id, title: "Bulk", body: "text", category: "general", createdAt: new Date().toISOString() })),
		);
		const uris = (await rpc("resources/list")).result.resources.map((r: { uri: string }) => r.uri);
		expect(uris).toHaveLength(MAX_LISTED_NOTES);
		expect(uris[0]).toBe(`note://${ids.at(-1)}`);
		expect(uris).not.toContain(`note://${ids[0]}`);
		expect((await readUri(`note://${ids[0]}`)).result.contents[0].text).toBe("text");
	});
});

describe("list-changed notification", () => {
	it("reaches an open listen stream after a create and a delete, but not after a failed delete", async () => {
		const stream = messages(await post("subscriptions/listen", { notifications: { resourcesListChanged: true } }));
		const next = async () => (await stream.next()).value as Message;
		expect((await next()).method).toBe("notifications/subscriptions/acknowledged");

		const id = await createNote("Visit Lahore Mart", "Tuesday.");
		expect((await next()).method).toBe("notifications/resources/list_changed");
		await callTool("delete_note", { id });
		expect((await next()).method).toBe("notifications/resources/list_changed");

		// Nothing changes here, so nothing may arrive before the time is up.
		const failed = await callTool("delete_note", { id });
		expect(failed.result.isError).toBe(true);
		const pending = next();
		const quiet = new Promise<string>((resolve) => setTimeout(() => resolve("quiet"), 300));
		expect(await Promise.race([pending, quiet])).toBe("quiet");

		await createNote("Ends the wait", "x"); // settles the pending read, so the stream can be closed
		await pending;
		await stream.return(undefined);
	});
});

describe("summarize_notes prompt", () => {
	const getPrompt = (args?: Record<string, string>) =>
		rpc("prompts/get", { name: "summarize_notes", ...(args ? { arguments: args } : {}) }, "summarize_notes");
	const textOf = (message: Message) => message.result.messages[0].content.text as string;

	it("is listed with two optional arguments", async () => {
		const { prompts } = (await rpc("prompts/list")).result;
		expect(prompts).toMatchObject([{ name: "summarize_notes", arguments: [{ name: "tag" }, { name: "days" }] }]);
		for (const argument of prompts[0].arguments) expect(argument.required).not.toBe(true);
	});

	it("covers all notes when the arguments are missing or blank", async () => {
		const noTag: (Record<string, string> | undefined)[] = [undefined, {}, { tag: "", days: "" }];
		for (const args of noTag) {
			const text = textOf(await getPrompt(args));
			expect(text).toContain("Summarize all my account notes.\n"); // no date limit
			for (const word of ["list_notes", "get_note", "note://"]) expect(text).toContain(word);
		}
	});

	it("narrows to a category, and refuses one that doesn't exist", async () => {
		expect(textOf(await getPrompt({ tag: "follow_up" }))).toContain('whose category is "follow_up"');
		expect((await getPrompt({ tag: "urgent" })).error).toMatchObject({ code: -32602 });
	});

	it("narrows to the last N days, alone or with a tag, using a date the server works out", async () => {
		const before = Date.now();
		const text = textOf(await getPrompt({ days: "7", tag: "call" }));
		const since = Date.parse(text.match(/created since (\S+) /)![1]);
		const week = 7 * 24 * 60 * 60 * 1000;
		expect(since).toBeGreaterThanOrEqual(before - week);
		expect(since).toBeLessThanOrEqual(Date.now() - week);
		expect(text).toContain("stop at the first one");
		expect(text).toContain('whose category is "call"');
		expect(textOf(await getPrompt({ days: "365" }))).toContain("all my account notes created since");
	});

	it.each(["0", "366", "-1", "1.5", "week"])("refuses days = %s", async (days) => {
		expect((await getPrompt({ days })).error).toMatchObject({ code: -32602 });
	});
});
