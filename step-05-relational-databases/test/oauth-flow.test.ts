import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { ORG_CLAIM } from "../src/auth/config.ts";
import { applyMigration } from "./auth-db.ts";
import { warmUp } from "./warm-up.ts";

const BASE = "http://localhost:5173";
const CALLBACK = "https://app.example.com/callback";
const VERIFIER = "a-test-code-verifier-that-is-long-enough-for-pkce-123";
let cookie = "";

/** A tiny browser: remembers cookies and never follows a redirect by itself. */
async function send(path: string, body?: object | URLSearchParams): Promise<Response> {
	const headers = new Headers({ Origin: BASE, "cf-connecting-ip": "203.0.113.9" });
	if (cookie) headers.set("Cookie", cookie);
	if (body && !(body instanceof URLSearchParams)) headers.set("Content-Type", "application/json");
	const response = await exports.default.fetch(
		new Request(new URL(path, BASE), {
			method: body ? "POST" : "GET",
			headers,
			body: body instanceof URLSearchParams ? body : body && JSON.stringify(body),
			redirect: "manual",
		}),
	);
	const fresh = response.headers.getSetCookie().map((c) => c.split(";")[0]!);
	if (fresh.length) cookie = fresh.join("; ");
	return response;
}
const base64url = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");

beforeAll(applyMigration);
beforeAll(warmUp);

describe("connecting an app", () => {
	it("goes from sign-up to consent to a token that names the company, not the role", async () => {
		// 1. The app registers itself, with a hostile name.
		const registered = await send("/api/auth/oauth2/register", {
			client_name: "<script>alert(1)</script>",
			redirect_uris: [CALLBACK],
			token_endpoint_auth_method: "none",
		});
		expect(registered.status).toBeLessThan(300);
		const { client_id } = (await registered.json()) as { client_id: string };

		// 2. It sends the person to sign in.
		const challenge = base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(VERIFIER)));
		const authorize = new URLSearchParams({
			client_id, response_type: "code", redirect_uri: CALLBACK, scope: "sales:read offline_access", state: "s1",
			code_challenge: challenge, code_challenge_method: "S256", resource: `${BASE}/mcp`,
		});
		const toSignIn = new URL((await send(`/api/auth/oauth2/authorize?${authorize}`)).headers.get("Location")!, BASE);
		expect(toSignIn.pathname).toBe("/sign-in");
		expect((await send(toSignIn.href)).status).toBe(200);

		// 3. They create an account. With one company there is nothing to choose, so consent is next.
		const signedUp = await send("/api/auth/sign-up/email", {
			name: "Ali", email: "ali@example.com", password: "a-long-test-password", oauth_query: toSignIn.search.slice(1),
		});
		expect(signedUp.status).toBe(200);
		const toConsent = new URL(((await signedUp.json()) as { url: string }).url, BASE);
		expect(toConsent.pathname).toBe("/consent");

		// 4. The consent page shows where they'll be sent, and the hostile name as harmless text.
		const consent = await send(toConsent.href);
		expect(consent.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
		const text = await consent.text();
		expect(text).toContain("app.example.com");
		expect(text).toContain("ali@example.com");
		expect(text).toContain("&lt;script&gt;alert(1)");
		expect(text).not.toContain("<script>alert(1)");

		// A changed link is refused.
		const tampered = new URL(toConsent);
		tampered.searchParams.set("redirect_uri", "https://evil.example.com/");
		expect((await send(tampered.href)).status).toBe(400);

		// 5. They click Allow, and the app swaps its code for a token.
		const allowed = await send("/api/auth/oauth2/consent", { accept: true, oauth_query: toConsent.search.slice(1) });
		const back = new URL(((await allowed.json()) as { url: string }).url);
		expect(back.origin + back.pathname).toBe(CALLBACK);
		const tokens = await send("/api/auth/oauth2/token", new URLSearchParams({
			grant_type: "authorization_code", code: back.searchParams.get("code")!, redirect_uri: CALLBACK, client_id, code_verifier: VERIFIER, resource: `${BASE}/mcp`,
		}));
		expect(tokens.status).toBe(200);
		const { access_token, refresh_token } = (await tokens.json()) as { access_token: string; refresh_token: string };
		const claims = JSON.parse(atob(access_token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as Record<string, unknown>;
		expect([claims.aud].flat()).toContain(`${BASE}/mcp`);
		expect(claims[ORG_CLAIM]).toBe(`personal-${claims.sub}`);
		expect(claims).not.toHaveProperty("role");

		// 6. That token opens /mcp.
		const listTools = () =>
			exports.default.fetch(new Request(`${BASE}/mcp`, {
				method: "POST",
				headers: { Host: "localhost", Authorization: `Bearer ${access_token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
				body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
			}));
		const opened = await listTools();
		expect(opened.status).toBe(200);
		expect(await opened.text()).toContain("answer_business_question");

		// 7. Removed from the company: the same token stops working at once, and can't be renewed.
		await env.AUTH_DB.prepare(`DELETE FROM "member" WHERE "userId" = ?`).bind(claims.sub).run();
		expect((await listTools()).status).toBe(403);
		const refused = await send("/api/auth/oauth2/token", new URLSearchParams({ grant_type: "refresh_token", refresh_token, client_id }));
		expect(refused.status).toBe(403);
	});

	it("shows an error instead of a consent form when the link isn't signed", async () => {
		expect((await send("/consent?client_id=x")).status).toBe(400);
	});
});
