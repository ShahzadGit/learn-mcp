import { env, exports } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import { callerFrom } from "../src/auth/caller.ts";
import { ORG_CLAIM } from "../src/auth/config.ts";
import { auth } from "../src/auth/index.ts";
import { protectMcp } from "../src/auth/protect.ts";
import { applyMigration } from "./auth-db.ts";
import { addMember, tokenFor } from "./tokens.ts";
import { warmUp } from "./warm-up.ts";

const BASE = env.BETTER_AUTH_URL;

function mcpRequest(token?: string, method = "tools/list", params: object = {}): Request {
	const headers = new Headers({ Host: "localhost", "Content-Type": "application/json", Accept: "application/json, text/event-stream" });
	if (token !== undefined) headers.set("Authorization", `Bearer ${token}`);
	return new Request(`${BASE}/mcp`, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
}
const send = (token?: string) => exports.default.fetch(mcpRequest(token));

beforeAll(async () => {
	await Promise.all([applyMigration(), warmUp()]);
	await addMember("ali", "karachi-foods", "member");
	await addMember("sara", "lahore-mart", "admin");
});

describe("the token check", () => {
	it("answers 401 without a token, and says where to sign in", async () => {
		const response = await send();
		expect(response.status).toBe(401);
		const challenge = response.headers.get("WWW-Authenticate")!;
		expect(challenge).toMatch(/^Bearer /);

		// Follow the trail an app follows: header -> what is protected -> who signs people in.
		const metadataUrl = challenge.match(/resource_metadata="([^"]+)"/)![1]!;
		const metadata = await (await exports.default.fetch(new Request(metadataUrl))).json();
		expect(metadata).toMatchObject({ resource: `${BASE}/mcp`, authorization_servers: [`${BASE}/api/auth`] });
	});

	it("accepts a valid token", async () => {
		expect((await send(await tokenFor("ali", "karachi-foods"))).status).toBe(200);
	});

	it.each([
		["issued for another server", { aud: "https://other.example.com/mcp" }],
		["issued by someone else", { iss: "https://evil.example.com" }],
		["expired", { exp: Math.floor(Date.now() / 1000) - 3600 }],
	])("answers 401 to a token %s", async (_name, claims) => {
		const response = await send(await tokenFor("ali", "karachi-foods", claims));
		expect(response.status).toBe(401);
		expect(response.headers.get("WWW-Authenticate")).toContain("resource_metadata=");
	});

	it("answers 401 to nonsense, and to a token whose company was edited after signing", async () => {
		expect((await send("nonsense")).status).toBe(401);

		const [head, body, signature] = (await tokenFor("ali", "karachi-foods")).split(".") as [string, string, string];
		const claims = JSON.parse(atob(body.replace(/-/g, "+").replace(/_/g, "/")));
		const forged = btoa(JSON.stringify({ ...claims, sub: "sara", [ORG_CLAIM]: "lahore-mart" }))
			.replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
		expect((await send(`${head}.${forged}.${signature}`)).status).toBe(401);
	});

	it("answers 403 to a valid token without the notes permission", async () => {
		const response = await send(await tokenFor("ali", "karachi-foods", { scope: "offline_access" }));
		expect(response.status).toBe(403);
		expect(response.headers.get("WWW-Authenticate")).toContain("insufficient_scope");
	});

	it("answers 403 when the person isn't in the company the token names", async () => {
		expect((await send(await tokenFor("ali", "lahore-mart"))).status).toBe(403);
	});

	it("still answers a browser's OPTIONS check, without giving anything away", async () => {
		const response = await exports.default.fetch(new Request(`${BASE}/mcp`, { method: "OPTIONS", headers: { Host: "localhost" } }));
		expect(response.status).toBe(200);
		expect(await response.text()).toBe("");
	});
});

describe("the caller inside a tool", () => {
	// The same guard and the same callerFrom() as src/index.ts, around a tool that reports who is calling.
	const whoami = protectMcp(
		createMcpHandler(({ authInfo }) => {
			const caller = callerFrom(authInfo);
			const server = new McpServer({ name: "whoami-test", version: "1.0.0" });
			server.registerTool("whoami", { inputSchema: z.object({ orgId: z.string().optional() }) }, async () => ({
				content: [{ type: "text", text: JSON.stringify(caller) }],
			}));
			return server;
		}),
		{ auth, db: env.AUTH_DB, baseURL: BASE },
	);
	async function ask(token: string, args: object = {}): Promise<unknown> {
		const response = await whoami(mcpRequest(token, "tools/call", { name: "whoami", arguments: args }));
		expect(response.status).toBe(200);
		const body = await response.text();
		const json = body.startsWith("{") ? body : body.split("\n").find((line) => line.startsWith("data: "))!.slice(6);
		return JSON.parse(JSON.parse(json).result.content[0].text);
	}

	it("is the person and company from the token, whatever the arguments say", async () => {
		const token = await tokenFor("ali", "karachi-foods");
		expect(await ask(token, { orgId: "lahore-mart" })).toEqual({ userId: "ali", orgId: "karachi-foods", role: "member" });
	});

	it("has the role as it is now, not as it was when the token was issued", async () => {
		await addMember("omar", "karachi-foods", "admin");
		const token = await tokenFor("omar", "karachi-foods");
		expect(await ask(token)).toMatchObject({ role: "admin" });
		await addMember("omar", "karachi-foods", "member");
		expect(await ask(token)).toMatchObject({ role: "member" });
	});

	it("is an error, not a guess, when nobody checked a token", () => {
		expect(() => callerFrom(undefined)).toThrow();
	});
});
