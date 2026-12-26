import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import worker from "../src/index.ts";
import { applyMigration } from "./auth-db.ts";
import { addMember, tokenFor } from "./tokens.ts";
import { warmUp } from "./warm-up.ts";

const VERSION = "2026-07-28";
type Reply = { method?: string; result?: any; error?: { code: number } }; // any: each test reads a different result shape

async function* messages(response: Response): AsyncGenerator<Reply> {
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
		await reader.cancel();
	}
}

/** One person's connection to the server, for one company. */
async function connect(userId: string, orgId: string) {
	const token = await tokenFor(userId, orgId);
	const post = (method: string, params: Record<string, unknown>, name?: string) =>
		worker.fetch(
			new Request("http://localhost/mcp", {
				method: "POST",
				headers: {
					Host: "localhost", Authorization: `Bearer ${token}`, "Content-Type": "application/json",
					Accept: "application/json, text/event-stream", "MCP-Protocol-Version": VERSION, "Mcp-Method": method,
					...(name ? { "Mcp-Name": name } : {}),
				},
				body: JSON.stringify({
					jsonrpc: "2.0", id: 1, method,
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
	const rpc = async (method: string, params: Record<string, unknown> = {}, name?: string): Promise<Reply> => {
		const response = await post(method, params, name);
		if (response.headers.get("Content-Type")?.includes("application/json")) return response.json();
		for await (const message of messages(response)) if (message.result || message.error) return message;
		throw new Error("The stream ended without a response");
	};
	const call = async (name: string, args: Record<string, unknown> = {}) => (await rpc("tools/call", { name, arguments: args }, name)).result;
	return {
		rpc, call,
		listen: async () => messages(await post("subscriptions/listen", { notifications: { resourcesListChanged: true } })),
		create: async (title: string) => (await call("create_note", { title, body: `${title} body` })).structuredContent.note.id as string,
		titles: async () => (await call("list_notes", { limit: 50 })).structuredContent.notes.map((n: { title: string }) => n.title) as string[],
	};
}
type Connection = Awaited<ReturnType<typeof connect>>;

// Ali and Sara are colleagues. Omar works for another company. Ali also belongs to Omar's company.
let ali: Connection, sara: Connection, omar: Connection, aliAtLahore: Connection;
beforeAll(async () => {
	await Promise.all([applyMigration(), warmUp()]);
	await addMember("ali", "karachi-foods", "member");
	await addMember("sara", "karachi-foods", "admin");
	await addMember("omar", "lahore-mart", "admin");
	await addMember("ali", "lahore-mart", "member");
	[ali, sara, omar, aliAtLahore] = await Promise.all([
		connect("ali", "karachi-foods"), connect("sara", "karachi-foods"), connect("omar", "lahore-mart"), connect("ali", "lahore-mart"),
	]);
});

describe("whose notes", () => {
	it("stores a note under its company and its owner", async () => {
		const id = await ali.create("Key check");
		const { keys } = await env.NOTES.list();
		expect(keys.map((k) => k.name)).toContain(`org:karachi-foods:user:ali:note:${id}`);
		for (const { name } of keys) expect(name).toMatch(/^org:[^:]+:user:[^:]+:note:n/);
	});

	it.each([
		["a colleague, even an admin", () => sara],
		["someone in another company", () => omar],
		["the same person connected for another company", () => aliAtLahore],
	])("is hidden from %s", async (_who, other) => {
		const id = await ali.create("Ali's secret");
		const missing = "n8264712345678ab12cd";

		const got = await other().call("get_note", { id });
		expect(got.isError).toBe(true);
		// The very same answer as for an ID that doesn't exist, so nobody can find out that the note is there.
		const text = (r: any) => r.content[0].text as string;
		expect(text(got).replace(id, "ID")).toBe(text(await other().call("get_note", { id: missing })).replace(missing, "ID"));

		expect((await other().call("delete_note", { id })).isError).toBe(true);
		expect((await other().rpc("resources/read", { uri: `note://${id}` }, `note://${id}`)).error?.code).toBe(-32602);
		expect(await other().titles()).not.toContain("Ali's secret");
		expect(JSON.stringify((await other().rpc("resources/list")).result)).not.toContain(id);

		// It is still there for Ali.
		expect((await ali.call("get_note", { id })).structuredContent.note.title).toBe("Ali's secret");
	});

	it("shows nobody else's notes to a caller using another person's page cursor", async () => {
		await ali.create("Page one");
		await ali.create("Page two");
		const { nextCursor } = (await ali.call("list_notes", { limit: 1 })).structuredContent;
		expect(nextCursor).toBeTruthy();
		await omar.create("Omar's own");
		const result = await omar.call("list_notes", { limit: 50, cursor: nextCursor });
		for (const note of result.structuredContent?.notes ?? []) expect(note.title).toBe("Omar's own");
	});

	it("tells only the owner that their list changed", async () => {
		const [aliStream, saraStream] = await Promise.all([ali.listen(), sara.listen()]);
		const next = async (stream: AsyncGenerator<Reply>) => (await stream.next()).value?.method as string;
		for (const stream of [aliStream, saraStream]) expect(await next(stream)).toBe("notifications/subscriptions/acknowledged");

		const saraNext = next(saraStream);
		await ali.create("Only Ali hears about this");
		expect(await next(aliStream)).toBe("notifications/resources/list_changed");
		const quiet = new Promise<string>((resolve) => setTimeout(() => resolve("quiet"), 300));
		expect(await Promise.race([saraNext, quiet])).toBe("quiet");

		await sara.create("Sara hears about her own"); // also settles the pending read, so the stream can close
		expect(await saraNext).toBe("notifications/resources/list_changed");
		await Promise.all([aliStream.return(undefined), saraStream.return(undefined)]);
	});
});

describe("list_company_members", () => {
	it("gives an admin the people in their own company only", async () => {
		const { structuredContent } = await sara.call("list_company_members");
		expect(structuredContent.members).toMatchObject([
			{ email: "ali@example.com", role: "member" },
			{ email: "sara@example.com", role: "admin" },
		]);
		expect(structuredContent.nextCursor).toBeNull();
	});

	it("goes through the list page by page", async () => {
		const first = (await sara.call("list_company_members", { limit: 1 })).structuredContent;
		expect(first.members.map((m: { email: string }) => m.email)).toEqual(["ali@example.com"]);
		const second = (await sara.call("list_company_members", { limit: 1, cursor: first.nextCursor })).structuredContent;
		expect(second).toMatchObject({ members: [{ email: "sara@example.com" }], nextCursor: null });
	});

	it("refuses a member with a clear 403, and gives away no names", async () => {
		const result = await ali.call("list_company_members");
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("403 Forbidden");
		expect(result.structuredContent).toBeUndefined();
		expect(JSON.stringify(result)).not.toContain("sara");
	});

	it("refuses an admin from the moment they are made a member, on the same token", async () => {
		await addMember("bilal", "karachi-foods", "admin");
		const bilal = await connect("bilal", "karachi-foods");
		expect((await bilal.call("list_company_members")).isError).toBeFalsy();
		await addMember("bilal", "karachi-foods", "member");
		expect((await bilal.call("list_company_members")).content[0].text).toContain("403 Forbidden");
		await env.AUTH_DB.prepare(`DELETE FROM "user" WHERE "id" = 'bilal'`).run();
	});
});
