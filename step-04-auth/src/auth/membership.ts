/** What a person may do inside a company. */
export type Membership = { orgId: string; role: string };

/** Every company this person belongs to, oldest first. Always read from D1, never remembered. */
export async function listMemberships(db: D1Database, userId: string): Promise<Membership[]> {
	const { results } = await db
		.prepare(`SELECT "organizationId" AS orgId, "role" FROM "member" WHERE "userId" = ? ORDER BY "createdAt", "id"`)
		.bind(userId)
		.all<Membership>();
	return results;
}

/**
 * Gives a person with no company one of their own, as its admin.
 *
 * The IDs are built from the user ID, and OR IGNORE skips rows that already exist, so two
 * sign-ins at the same moment still make ONE company. batch() saves both rows or neither.
 */
export async function createPersonalCompany(db: D1Database, userId: string): Promise<Membership> {
	const orgId = `personal-${userId}`;
	const now = new Date().toISOString();
	await db.batch([
		db
			.prepare(`INSERT OR IGNORE INTO "organization" ("id", "name", "slug", "createdAt") VALUES (?, ?, ?, ?)`)
			.bind(orgId, "Personal company", orgId, now),
		db
			.prepare(`INSERT OR IGNORE INTO "member" ("id", "organizationId", "userId", "role", "createdAt") VALUES (?, ?, ?, ?, ?)`)
			.bind(orgId, orgId, userId, "admin", now),
	]);
	return { orgId, role: "admin" };
}

/** This person's membership of one company, or null if they aren't in it. Runs on every MCP request. */
export function getMembership(db: D1Database, userId: string, orgId: string): Promise<Membership | null> {
	return db
		.prepare(`SELECT "organizationId" AS orgId, "role" FROM "member" WHERE "userId" = ? AND "organizationId" = ?`)
		.bind(userId, orgId)
		.first<Membership>();
}

export type CompanyMember = { name: string; email: string; role: string; joinedAt: string };

/** One page of a company's people, in email order. Pass the last email as afterEmail for the next page. */
export async function listCompanyMembers(db: D1Database, orgId: string, limit: number, afterEmail = ""): Promise<CompanyMember[]> {
	const { results } = await db
		.prepare(
			`SELECT u."name", u."email", m."role", m."createdAt" AS joinedAt
			 FROM "member" m JOIN "user" u ON u."id" = m."userId"
			 WHERE m."organizationId" = ? AND u."email" > ? ORDER BY u."email" LIMIT ?`,
		)
		.bind(orgId, afterEmail, limit)
		.all<CompanyMember>();
	return results;
}
