import { env } from "cloudflare:workers";
import { NOTES_SCOPE, ORG_CLAIM } from "../src/auth/config.ts";
import { auth } from "../src/auth/index.ts";

const BASE = env.BETTER_AUTH_URL;

/** Puts a person in a company, creating both if needed. Call it again to change their role. */
export async function addMember(userId: string, orgId: string, role: string): Promise<void> {
	const now = new Date().toISOString();
	const db = env.AUTH_DB;
	await db.batch([
		db.prepare(`INSERT OR IGNORE INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt") VALUES (?, ?, ?, 0, ?, ?)`)
			.bind(userId, userId, `${userId}@example.com`, now, now),
		db.prepare(`INSERT OR IGNORE INTO "organization" ("id", "name", "slug", "createdAt") VALUES (?, ?, ?, ?)`)
			.bind(orgId, orgId, orgId, now),
		db.prepare(`INSERT OR REPLACE INTO "member" ("id", "organizationId", "userId", "role", "createdAt") VALUES (?, ?, ?, ?, ?)`)
			.bind(`${orgId}:${userId}`, orgId, userId, role, now),
	]);
}

/**
 * An access token signed with the server's real key, without going through the sign-in pages
 * (oauth-flow.test.ts does that). Pass claims to make a token that is wrong in one way.
 */
export async function tokenFor(userId: string, orgId: string, claims: Record<string, unknown> = {}): Promise<string> {
	const now = Math.floor(Date.now() / 1000);
	const { token } = await auth.api.signJWT({
		body: {
			payload: {
				iss: `${BASE}/api/auth`, aud: `${BASE}/mcp`, sub: userId, azp: "test-app",
				scope: NOTES_SCOPE, iat: now, exp: now + 600, [ORG_CLAIM]: orgId, ...claims,
			},
		},
	});
	return token;
}
