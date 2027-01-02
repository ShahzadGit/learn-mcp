import { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

// Connects as the Worker's own role. The other tests connect as a superuser, which may do anything,
// so they can't show what this role is refused. (The test Postgres asks nobody for a password.)
const url = Object.assign(new URL(process.env.TEST_DATABASE_URL!), { username: "sales_connector" }).href;
let db: Client;

beforeAll(async () => {
	db = new Client({ connectionString: url });
	await db.connect();
});
afterAll(() => db.end());

// Each test's changes are undone.
beforeEach(async () => void (await db.query("BEGIN")));
afterEach(async () => void (await db.query("ROLLBACK")));

const rows = async (sql: string) => (await db.query(sql)).rows;

describe("the connector role", () => {
	it("can't bypass row-level security, and has no other special power", async () => {
		expect(await rows(`SELECT rolname, rolbypassrls, rolsuper, rolcreaterole, rolcreatedb, rolreplication
			FROM pg_roles WHERE rolname = current_user`)).toEqual([
			{ rolname: "sales_connector", rolbypassrls: false, rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolreplication: false },
		]);
		// Power can also come from a role it belongs to, as it does with neon_superuser.
		expect(await rows("SELECT 1 FROM pg_auth_members WHERE member = current_user::regrole")).toEqual([]);
	});

	it("has exactly these rights on tables, and owns none", async () => {
		// Asks about every table there is, so a right added by a later migration shows up here too.
		expect(await rows(`
			SELECT c.oid::regclass::text AS "table", string_agg(p.name, ' ' ORDER BY p.name) AS rights
			FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
			CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) AS p (name)
			WHERE n.nspname IN ('public', 'staging') AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND has_table_privilege(c.oid, p.name)
			GROUP BY c.oid ORDER BY c.oid::regclass::text COLLATE "C"`)).toEqual([
			{ table: "categories", rights: "DELETE INSERT SELECT UPDATE" },
			{ table: "customers", rights: "DELETE INSERT SELECT UPDATE" },
			{ table: "order_items", rights: "DELETE INSERT SELECT UPDATE" },
			{ table: "orders", rights: "DELETE INSERT SELECT UPDATE" },
			{ table: "products", rights: "DELETE INSERT SELECT UPDATE" },
			{ table: "staging.flat_sales", rights: "SELECT" },
		]);
		expect(await rows("SELECT relname FROM pg_class WHERE relowner = current_user::regrole")).toEqual([]);
	});

	it("can record an order, with a number from the database", async () => {
		const [order] = await rows("INSERT INTO orders (org_id, customer_id, order_date) VALUES ('lahore-mart', 1, '2026-12-01') RETURNING order_id");
		await db.query("INSERT INTO order_items VALUES ('lahore-mart', $1, 1, 2, 500)", [order.order_id]);
		expect((await db.query("UPDATE order_items SET quantity = 3 WHERE org_id = 'lahore-mart' AND order_id = $1", [order.order_id])).rowCount).toBe(1);
		expect((await db.query("DELETE FROM orders WHERE org_id = 'lahore-mart' AND order_id = $1", [order.order_id])).rowCount).toBe(1);
	});

	it.each([
		["create a table", "CREATE TABLE public.sneaky (id int)"],
		["create a schema", "CREATE SCHEMA sneaky"],
		["add a column", "ALTER TABLE orders ADD COLUMN sneaky int"],
		["turn row-level security off", "ALTER TABLE orders DISABLE ROW LEVEL SECURITY"],
		["drop a table", "DROP TABLE order_items"],
		["empty a table", "TRUNCATE order_items"],
		["create a role", "CREATE ROLE sneaky"],
		["let itself skip the policies", "ALTER ROLE sales_connector BYPASSRLS"],
		["change the old spreadsheet", "DELETE FROM staging.flat_sales"],
		["read the list of migrations", "SELECT * FROM schema_migrations"],
	])("can't %s", async (_what, sql) => {
		await expect(db.query(sql)).rejects.toThrow(/permission denied|must be owner|must be superuser/);
	});
});
