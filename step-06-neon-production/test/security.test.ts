import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { applyMigration } from "./auth-db.ts";
import { addMember, tokenFor } from "./tokens.ts";
import { warmUp } from "./warm-up.ts";

const BASE = env.BETTER_AUTH_URL;
const CALLBACK = "https://app.example.com/callback";
const LOCAL_CALLBACK = "http://localhost:3000/callback";

let visitor = 0;
type Options = { body?: object | URLSearchParams; origin?: string; cookie?: string };
function send(path: string, { body, origin = BASE, cookie }: Options = {}): Promise<Response> {
	// A new address each time, so these tests don't run into the rate limits.
	const headers = new Headers({ Origin: origin, "cf-connecting-ip": `203.0.113.${++visitor}` });
	if (cookie) headers.set("Cookie", cookie);
	const form = body instanceof URLSearchParams;
	if (body && !form) headers.set("Content-Type", "application/json");
	return exports.default.fetch(
		new Request(new URL(path, BASE), { method: body ? "POST" : "GET", headers, body: form ? body : body && JSON.stringify(body), redirect: "manual" }),
	);
}
const register = (redirect_uri: string, extra: object = {}) =>
	send("/api/auth/oauth2/register", { body: { client_name: "Test", redirect_uris: [redirect_uri], token_endpoint_auth_method: "none", ...extra } });
const clientFor = async (redirect_uri: string) => ((await (await register(redirect_uri)).json()) as { client_id: string }).client_id;
const authorizeUrl = (params: Record<string, string>) =>
	`/api/auth/oauth2/authorize?${new URLSearchParams({
		response_type: "code", scope: "sales:read", state: "s", resource: `${BASE}/mcp`,
		code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", code_challenge_method: "S256", ...params,
	})}`;

beforeAll(async () => {
	await Promise.all([applyMigration(), warmUp()]);
	await addMember("ali", "karachi-foods", "member");
});

describe("redirect addresses", () => {
	it.each(["javascript:alert(1)", "data:text/html,x", "http://app.example.com/callback", "https://u:p@app.example.com/callback", "https://app.example.com/callback#x"])(
		"can't be registered as %s",
		async (uri) => {
			expect((await register(uri)).status).toBe(400);
		},
	);

	it.each(["https://evil.example.com/callback", `${CALLBACK}/extra`, `${CALLBACK}?next=evil`])(
		"must match the registered one exactly, unlike %s",
		async (redirect_uri) => {
			const response = await send(authorizeUrl({ client_id: await clientFor(CALLBACK), redirect_uri }));
			// Never sent to the unknown address, not even with an error.
			const location = new URL(response.headers.get("Location") ?? "/auth-error", BASE);
			expect(location.origin + location.pathname).toBe(`${BASE}/auth-error`);
		},
	);

	it("get a warning on the consent page when they are on the person's own computer", async () => {
		const signUp = await send("/api/auth/sign-up/email", { body: { name: "Sara", email: "sara@example.com", password: "a-long-test-password" } });
		expect(signUp.status).toBe(200);
		const cookie = signUp.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
		const consentText = async (redirect_uri: string) => {
			const response = await send(authorizeUrl({ client_id: await clientFor(redirect_uri), redirect_uri }), { cookie });
			const consent = new URL(response.headers.get("Location")!, BASE);
			expect(consent.pathname).toBe("/consent");
			return (await send(consent.href, { cookie })).text();
		};
		expect(await consentText(LOCAL_CALLBACK)).toContain("a program on your own computer");
		expect(await consentText(CALLBACK)).not.toContain("a program on your own computer");
	});
});

describe("ways to get a token", () => {
	it("are a person signing in, or renewing that, and nothing else", async () => {
		const metadata = await (await send("/.well-known/oauth-authorization-server/api/auth")).json();
		expect(metadata).toMatchObject({ grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"] });

		const machine = await send("/api/auth/oauth2/token", {
			body: new URLSearchParams({ grant_type: "client_credentials", client_id: "x", client_secret: "y", scope: "sales:read" }),
		});
		expect(machine.status).toBe(400);
		expect(await machine.json()).toMatchObject({ error: "unsupported_grant_type" });
	});

	it("need PKCE, so a stolen code is useless", async () => {
		const url = new URL(authorizeUrl({ client_id: await clientFor(CALLBACK), redirect_uri: CALLBACK }), BASE);
		url.searchParams.delete("code_challenge");
		url.searchParams.delete("code_challenge_method");
		const location = new URL((await send(url.href)).headers.get("Location")!, BASE);
		expect(location.searchParams.get("error")).toBe("invalid_request");
		expect(location.searchParams.has("code")).toBe(false);
	});
});

describe("other websites", () => {
	const evil = "https://evil.example.com";

	it("can't use a signed-in person's cookie to sign in or to press Allow", async () => {
		const cookie = "better-auth.session_token=anything"; // the origin is checked when a cookie comes along
		for (const path of ["/api/auth/sign-in/email", "/api/auth/oauth2/consent", "/api/auth/organization/set-active"]) {
			const response = await send(path, { origin: evil, cookie, body: { email: "ali@example.com", password: "x", accept: true, organizationId: "x" } });
			expect(response.status, path).toBe(403);
		}
	});

	it("can't call /mcp from a browser, even with a valid token", async () => {
		const response = await exports.default.fetch(
			new Request(`${BASE}/mcp`, {
				method: "POST",
				headers: {
					Host: "localhost", Origin: evil, Authorization: `Bearer ${await tokenFor("ali", "karachi-foods")}`,
					"Content-Type": "application/json", Accept: "application/json, text/event-stream",
				},
				body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
			}),
		);
		expect(response.status).toBe(403);
	});
});

it("refuses a token that says it needs no signature", async () => {
	const [, body] = (await tokenFor("ali", "karachi-foods")).split(".");
	const header = btoa(JSON.stringify({ alg: "none" })).replace(/=/g, "");
	const response = await exports.default.fetch(
		new Request(`${BASE}/mcp`, { method: "POST", headers: { Host: "localhost", Authorization: `Bearer ${header}.${body}.` }, body: "{}" }),
	);
	expect(response.status).toBe(401);
});
