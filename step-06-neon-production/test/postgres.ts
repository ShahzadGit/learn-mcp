import { execFileSync } from "node:child_process";
import { existsSync, globSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { migrate } from "../scripts/migrate.ts";
import { seedCompany } from "../scripts/seed-company.ts";

/**
 * Starts a real Postgres for this test run only, in a new temporary folder on its own port, and applies
 * the real migrations. It never touches a Postgres you already run, or Neon. Vitest calls the returned
 * function at the end, which stops the server and deletes the folder.
 */
export default async function startPostgres(): Promise<() => Promise<void>> {
	const url = new URL(process.env.TEST_DATABASE_URL!);
	const folder = await mkdtemp(join(tmpdir(), "learn-mcp-pg-"));
	const data = join(folder, "data");
	const pgCtl = (...args: string[]) => run("pg_ctl", ["-D", data, "-w", ...args]);

	const stop = async () => {
		if (existsSync(join(data, "postmaster.pid"))) pgCtl("-m", "immediate", "stop");
		await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
	};
	try {
		// "trust" means no password. That is fine here: it holds sample data and listens on this computer only.
		run("initdb", ["-D", data, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C", "--no-sync"]);
		// -F skips flushing to disk: faster, and this data is thrown away anyway.
		pgCtl("-l", join(folder, "server.log"), "-o", `-F -h 127.0.0.1 -p ${url.port}`, "start");
		await migrate(url.href, "db/migrations");
		await addCompanies(url.href);
	} catch (error) {
		await stop();
		throw error;
	}
	return stop;
}

/** Two companies for the tests: Karachi Foods gets the demo sales, and Lahore Mart a few hand-made ones. */
async function addCompanies(connectionString: string): Promise<void> {
	await seedCompany(connectionString, "karachi-foods");
	const db = new Client({ connectionString });
	await db.connect();
	await db.query(await readFile("test/lahore-mart.sql", "utf8"));
	await db.end();
}

// stdio is ignored because the server would otherwise keep our output open, and this call would never return.
const run = (program: string, args: string[]) => execFileSync(join(postgresBin(), program), args, { stdio: "ignore" });

/** The folder with the Postgres programs. Set PG_BIN if yours is somewhere else. */
function postgresBin(): string {
	const usual = ["C:/Program Files/PostgreSQL/*/bin", "/usr/lib/postgresql/*/bin", "/opt/homebrew/opt/postgresql*/bin"];
	const found = process.env.PG_BIN ?? usual.flatMap((pattern) => globSync(pattern)).at(-1);
	if (!found) throw new Error("The tests need PostgreSQL installed on this computer. If it is, set PG_BIN to its bin folder.");
	return found;
}
