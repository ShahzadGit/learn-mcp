import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { auth } from "../src/auth/index.ts";
import { applyMigration } from "./auth-db.ts";
import { createPersonalCompany, listMemberships } from "../src/auth/membership.ts";

const BASE = "http://localhost:5173";

const signUp = (email: string) =>
	auth.handler(
		new Request(`${BASE}/api/auth/sign-up/email`, {
			method: "POST",
			headers: { "Content-Type": "application/json", Origin: BASE, "cf-connecting-ip": "203.0.113.7" },
			body: JSON.stringify({ email, password: "a-long-test-password", name: "Test" }),
		}),
	);

beforeAll(applyMigration);

describe("sign-up", () => {
	it("gives a listed person one personal company, as its admin", async () => {
		const response = await signUp("ali@example.com");
		expect(response.status).toBe(200);
		const { user } = (await response.json()) as { user: { id: string } };
		const expected = [{ orgId: `personal-${user.id}`, role: "admin" }];
		expect(await listMemberships(env.AUTH_DB, user.id)).toEqual(expected);

		// Running it again must not make a second company.
		await createPersonalCompany(env.AUTH_DB, user.id);
		expect(await listMemberships(env.AUTH_DB, user.id)).toEqual(expected);

		const session = await env.AUTH_DB.prepare(`SELECT "activeOrganizationId" AS org FROM "session" WHERE "userId" = ?`).bind(user.id).first();
		expect(session).toEqual({ org: `personal-${user.id}` });
	});

	it("refuses an email that isn't on the list, and saves nothing", async () => {
		expect((await signUp("stranger@example.com")).status).toBe(403);
		const row = await env.AUTH_DB.prepare(`SELECT "id" FROM "user" WHERE "email" = ?`).bind("stranger@example.com").first();
		expect(row).toBeNull();
	});
});

describe("discovery", () => {
	it("tells apps what is protected and where to sign in", async () => {
		const response = await auth.handler(new Request(`${BASE}/.well-known/oauth-protected-resource/mcp`));
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ resource: `${BASE}/mcp`, authorization_servers: [`${BASE}/api/auth`] });
	});

	it("offers both ways for an app to identify itself", async () => {
		const response = await auth.handler(new Request(`${BASE}/.well-known/oauth-authorization-server/api/auth`));
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({
			client_id_metadata_document_supported: true,
			registration_endpoint: `${BASE}/api/auth/oauth2/register`,
		});
	});
});
