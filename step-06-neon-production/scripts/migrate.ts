import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "pg";
import { connectionStringFor } from "./target.ts";

/**
 * Applies the numbered SQL files in a folder, in order, each exactly once.
 * The schema_migrations table remembers which files ran. Returns the names of the files it applied.
 */
export async function migrate(connectionString: string, folder: string): Promise<string[]> {
	const files = await readMigrations(folder);
	const db = new Client({ connectionString: directUrl(connectionString), connectionTimeoutMillis: 20_000 });
	db.on("error", (error) => console.error("Connection error:", error.message));

	try {
		await db.connect();
		// Only one runner at a time: a second one waits here. Closing the connection releases the lock.
		await db.query("SELECT pg_advisory_lock(505)");
		await db.query(`
			CREATE TABLE IF NOT EXISTS public.schema_migrations (
				name       text        PRIMARY KEY,
				checksum   text        NOT NULL,
				applied_at timestamptz NOT NULL DEFAULT now()
			)`);
		const { rows: applied } = await db.query<{ name: string; checksum: string }>(
			`SELECT name, checksum FROM public.schema_migrations ORDER BY name COLLATE "C"`,
		);

		// What already ran must be exactly the first files in the folder. This one check catches a file that
		// was edited, renamed, deleted, or slipped in before one that already ran.
		applied.forEach((done, i) => {
			const file = files[i];
			if (file?.name !== done.name || file.checksum !== done.checksum) {
				throw new Error(`${done.name} already ran here, but the files no longer match it. Put it back as it was, and make your change in a new migration.`);
			}
		});

		const pending = files.slice(applied.length);
		for (const { name, sql, checksum } of pending) {
			// The file's changes and the record of them are saved together, or not at all.
			await db.query("BEGIN");
			try {
				await db.query(sql);
				await db.query("INSERT INTO public.schema_migrations (name, checksum) VALUES ($1, $2)", [name, checksum]);
				await db.query("COMMIT");
			} catch (error) {
				await db.query("ROLLBACK");
				throw new Error(`${name} failed and was undone: ${(error as Error).message}`, { cause: error });
			}
		}
		return pending.map(({ name }) => name);
	} finally {
		await db.end().catch(() => {});
	}
}

async function readMigrations(folder: string) {
	const names = (await readdir(folder)).filter((name) => name.endsWith(".sql")).sort();
	const numbers = new Set<string>();
	for (const name of names) {
		const number = /^(\d{3})_[a-z0-9_]+\.sql$/.exec(name)?.[1];
		if (!number) throw new Error(`${name} must be named like 001_what_it_does.sql`);
		if (numbers.has(number)) throw new Error(`Two migrations are numbered ${number}.`);
		numbers.add(number);
	}
	return Promise.all(
		names.map(async (name) => {
			// Git on Windows may change line endings. That isn't an edit, so it must not change the checksum.
			const sql = (await readFile(join(folder, name), "utf8")).replaceAll("\r\n", "\n");
			return { name, sql, checksum: createHash("sha256").update(sql).digest("hex") };
		}),
	);
}

/** Neon's pooled address ends its first part in "-pooler". Migrations need the direct one, without it. */
export function directUrl(connectionString: string): string {
	const url = new URL(connectionString);
	url.hostname = url.hostname.replace("-pooler.", ".");
	return url.href;
}

// Runs only from the command line, not when a test imports this file:
//   npm run db:migrate              the dev branch   (DATABASE_URL in .env.owner.dev)
//   npm run db:migrate -- step-06   the live branch  (DATABASE_URL in .env.owner.step-06)
if (import.meta.main) {
	const target = process.argv[2] ?? "dev";
	try {
		const ran = await migrate(await connectionStringFor(target), "db/migrations");
		console.log(ran.length ? `Applied to ${target}:\n${ran.map((name) => `  ${name}`).join("\n")}` : `${target} is already up to date.`);
	} catch (error) {
		console.error((error as Error).message);
		process.exitCode = 1;
	}
}
