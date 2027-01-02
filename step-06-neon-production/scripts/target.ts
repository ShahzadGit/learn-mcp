import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";

/**
 * Which git-ignored file holds the OWNER connection string of each Neon branch. It is kept apart from the
 * Worker's own secrets (.dev.vars, .env.step-06), because a deploy uploads everything in those.
 */
const ENV_FILES: Record<string, string> = { dev: ".env.owner.dev", "step-06": ".env.owner.step-06" };

export async function connectionStringFor(target: string): Promise<string> {
	const envFile = ENV_FILES[target];
	if (!envFile) throw new Error(`Unknown target "${target}". Use dev or step-06.`);
	const { DATABASE_URL } = parseEnv(await readFile(envFile, "utf8"));
	if (!DATABASE_URL) throw new Error(`Add DATABASE_URL to ${envFile} first.`);
	return DATABASE_URL;
}
