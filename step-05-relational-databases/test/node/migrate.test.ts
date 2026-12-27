import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { directUrl, migrate } from "../../scripts/migrate.ts";

const server = process.env.TEST_DATABASE_URL!;
let folder: string;
let url: string;
let count = 0;

async function query(connectionString: string, sql: string) {
	const db = new Client({ connectionString });
	await db.connect();
	try {
		return (await db.query(sql)).rows;
	} finally {
		await db.end();
	}
}
const file = (name: string, sql: string) => writeFile(join(folder, name), sql);

// Every test gets its own empty database and its own folder of migrations.
beforeEach(async () => {
	const name = `runner_${++count}`;
	await query(server, `CREATE DATABASE ${name}`);
	url = Object.assign(new URL(server), { pathname: `/${name}` }).href;
	folder = await mkdtemp(join(tmpdir(), "learn-mcp-migrations-"));
	await file("001_shops.sql", "CREATE TABLE shops (id int PRIMARY KEY);\n");
	await file("002_first_shop.sql", "INSERT INTO shops VALUES (1);\n");
});
afterEach(() => rm(folder, { recursive: true, force: true }));

describe("the migration runner", () => {
	it("applies files in order, once each", async () => {
		expect(await migrate(url, folder)).toEqual(["001_shops.sql", "002_first_shop.sql"]);
		expect(await migrate(url, folder)).toEqual([]);
		await file("003_second_shop.sql", "INSERT INTO shops VALUES (2);");
		expect(await migrate(url, folder)).toEqual(["003_second_shop.sql"]);
		expect(await query(url, "SELECT id FROM shops ORDER BY id")).toEqual([{ id: 1 }, { id: 2 }]);
	});

	it("lets two runs at the same moment apply everything only once", async () => {
		const runs = await Promise.all([migrate(url, folder), migrate(url, folder)]);
		expect(runs.map((ran) => ran.length).sort()).toEqual([0, 2]);
	});

	it("undoes a whole file when part of it fails, and doesn't record it", async () => {
		await file("003_broken.sql", "INSERT INTO shops VALUES (3); INSERT INTO no_such_table VALUES (1);");
		await expect(migrate(url, folder)).rejects.toThrow(/003_broken\.sql failed and was undone/);
		expect(await query(url, "SELECT id FROM shops")).toEqual([{ id: 1 }]);
		expect(await query(url, "SELECT name FROM schema_migrations ORDER BY name")).toHaveLength(2);
	});

	it("stops when a file that already ran was edited, but not for Windows line endings", async () => {
		await migrate(url, folder);
		await file("001_shops.sql", "CREATE TABLE shops (id int PRIMARY KEY);\r\n");
		expect(await migrate(url, folder)).toEqual([]);
		await file("001_shops.sql", "CREATE TABLE shops (id bigint PRIMARY KEY);\n");
		await expect(migrate(url, folder)).rejects.toThrow(/001_shops\.sql already ran/);
	});

	it("stops when a file is missing, or slipped in before one that ran", async () => {
		await migrate(url, folder);
		await file("000_late.sql", "SELECT 1;");
		await expect(migrate(url, folder)).rejects.toThrow(/already ran/);
		await rm(join(folder, "000_late.sql"));
		await rm(join(folder, "002_first_shop.sql"));
		await expect(migrate(url, folder)).rejects.toThrow(/002_first_shop\.sql already ran/);
	});

	it("refuses unclear file names", async () => {
		await file("002_again.sql", "SELECT 1;");
		await expect(migrate(url, folder)).rejects.toThrow(/Two migrations are numbered 002/);
		await rm(join(folder, "002_again.sql"));
		await file("3-shops.sql", "SELECT 1;");
		await expect(migrate(url, folder)).rejects.toThrow(/must be named like/);
	});

	it("uses Neon's direct address, and changes nothing else in the string", () => {
		expect(directUrl("postgresql://u:p%40ss@ep-a-b-1-pooler.eu.aws.neon.tech/db?sslmode=verify-full")).toBe(
			"postgresql://u:p%40ss@ep-a-b-1.eu.aws.neon.tech/db?sslmode=verify-full",
		);
	});
});
