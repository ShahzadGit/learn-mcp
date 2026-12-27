import { describe, expect, it } from "vite-plus/test";
import { withSalesDb } from "../src/db/client.ts";

describe("the sales database connection", () => {
	it("reaches a real Postgres from the Workers runtime, with values passed as parameters", async () => {
		const name = "O'Brien'; DROP TABLE public.schema_migrations; --";
		const rows = await withSalesDb(async (db) => (await db.query("SELECT $1::text AS name", [name])).rows);
		expect(rows).toEqual([{ name }]); // came back as plain text; nothing in it ran
		const table = await withSalesDb(async (db) => (await db.query("SELECT to_regclass('public.schema_migrations') AS t")).rows);
		expect(table).toEqual([{ t: "schema_migrations" }]);
	});

	it("refuses to write", async () => {
		await expect(withSalesDb((db) => db.query("CREATE TABLE public.sneaky (id int)"))).rejects.toThrow(/read-only transaction/);
	});

	it("fails with an error, instead of hanging or crashing, when the database can't be reached", async () => {
		// Port 1 is never a Postgres server.
		await expect(withSalesDb((db) => db.query("SELECT 1"), "postgresql://nobody@127.0.0.1:1/none")).rejects.toThrow();
	});
});
