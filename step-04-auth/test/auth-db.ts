import { env } from "cloudflare:workers";
import migration from "../migrations/0001_auth.sql?raw";

/** Gives the tests' own simulated D1 the same tables the real database gets. */
export async function applyMigration(): Promise<void> {
	const statements = migration.split(";").map((sql) => sql.trim()).filter(Boolean);
	await env.AUTH_DB.batch(statements.map((sql) => env.AUTH_DB.prepare(sql)));
}
