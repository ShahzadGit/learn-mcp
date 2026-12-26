import { requireMcpAuth } from "@better-auth/mcp";
import type { StatelessMcpHandler } from "agents/mcp/server";
import type { Caller } from "./caller.ts";
import { type Auth, mcpResource, NOTES_SCOPE, ORG_CLAIM } from "./config.ts";
import { getMembership } from "./membership.ts";

/** The part of an MCP handler the guard needs. */
export type McpFetch = Pick<StatelessMcpHandler, "fetch">;
export type ProtectOptions = { auth: Auth; db: D1Database; baseURL: string };

/**
 * Puts the token check in front of an MCP handler.
 *
 * requireMcpAuth checks the token's signature, issuer, audience (was it issued for THIS server?),
 * expiry and scope. If that fails it answers 401 (or 403 for a missing scope) itself, with the
 * WWW-Authenticate header that tells the app where to sign in, and the code below never runs.
 */
export function protectMcp(mcpHandler: McpFetch, { auth, db, baseURL }: ProtectOptions) {
	const guarded = requireMcpAuth(
		auth,
		async (request, claims) => {
			const userId = claims.sub;
			const orgId = claims[ORG_CLAIM];

			// The token says who they are and which company they chose. Whether they STILL belong to it,
			// and as what, can change while the token is valid, so that is looked up every time.
			const membership =
				typeof userId === "string" && typeof orgId === "string" ? await getMembership(db, userId, orgId) : null;
			if (!membership || !userId) return notAMember();

			// Better Auth can store several roles as "member,admin". Anything that isn't admin gets the lesser rights.
			const role = membership.role.split(",").includes("admin") ? "admin" : "member";
			const caller: Caller = { userId, orgId: membership.orgId, role };

			return mcpHandler.fetch(request, {
				authInfo: {
					token: "", // required by the type, but no tool needs the real token, so it stops here
					clientId: String(claims.azp),
					scopes: String(claims.scope).split(" "),
					extra: { caller },
				},
			});
		},
		{ resource: mcpResource(baseURL), requiredScopes: [NOTES_SCOPE] },
	);

	return (request: Request): Promise<Response> =>
		// A browser asks permission with OPTIONS before its real request, and can't send a token with it.
		// The MCP handler answers with CORS headers only.
		request.method === "OPTIONS" ? mcpHandler.fetch(request) : guarded(request);
}

/** 403, not 401: the token is fine, so signing in again with the same company wouldn't help. */
function notAMember(): Response {
	return Response.json(
		{
			jsonrpc: "2.0",
			error: { code: -32000, message: "You are not a member of the company this connection was made for. Reconnect and choose another company." },
			id: null,
		},
		{ status: 403 },
	);
}
