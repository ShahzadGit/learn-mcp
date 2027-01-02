import { env } from "cloudflare:workers";
import { Client } from "pg";

/**
 * Runs read-only queries on the sales database (Neon), then closes the connection.
 *
 * One connection per call, never one shared in memory: a Worker can't use a connection
 * that a different request opened. Always pass values as parameters ($1, $2), never by building SQL text.
 */
export async function withSalesDb<T>(run: (db: Client) => Promise<T>, connectionString: string = env.DATABASE_URL): Promise<T> {
	// 20 s to connect: a secure connection takes several round trips, which add up on a slow network.
	const db = new Client({ connectionString, connectionTimeoutMillis: 20_000, query_timeout: 15_000 });

	// A connection can drop while no query is waiting on it. pg reports that as an "error" event, and an
	// event nobody listens to crashes the request. Only the message is logged, never connection details.
	// Once we close it ourselves, "socket closed" is expected, so it isn't logged as a problem.
	let closing = false;
	db.on("error", (error) => {
		if (!closing) console.error("[sales db] connection error:", error.message);
	});

	try {
		await db.connect();
		// Postgres itself refuses any write in here, even if a query is wrong.
		await db.query("BEGIN READ ONLY");
		const result = await run(db);
		await db.query("COMMIT");
		return result;
	} finally {
		// Closing also undoes an unfinished transaction. A failure to close must not hide the real result.
		closing = true;
		await db.end().catch(() => {});
	}
}
