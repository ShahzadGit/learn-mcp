import { env } from "cloudflare:workers";
import { auth } from "./auth/index.ts";
import { protectMcp } from "./auth/protect.ts";
import { mcpHandler } from "./mcp-handler.ts";
import { consentPage, errorPage, selectCompanyPage, signInPage } from "./pages/auth-pages.ts";

// The only way to reach mcpHandler from outside: the token is checked first.
const protectedMcp = protectMcp(mcpHandler, { auth, db: env.AUTH_DB, baseURL: env.BETTER_AUTH_URL });

export default {
	fetch(request): Promise<Response> | Response {
		const url = new URL(request.url);

		// The MCP endpoint, for signed-in callers only.
		if (url.pathname === "/mcp") {
			return protectedMcp(request);
		}
		// Better Auth answers its own endpoints, and the documents that tell apps where to sign in.
		if (url.pathname.startsWith("/api/auth/") || url.pathname.startsWith("/.well-known/")) {
			return auth.handler(request);
		}
		// The pages a person sees while connecting an app.
		if (request.method === "GET") {
			if (url.pathname === "/sign-in") return signInPage();
			if (url.pathname === "/select-company") return selectCompanyPage(request, auth);
			if (url.pathname === "/consent") return consentPage(request, auth);
			if (url.pathname === "/auth-error") return errorPage(request);
		}
		return new Response("Not found. The MCP endpoint is /mcp.", { status: 404 });
	},
} satisfies ExportedHandler;
