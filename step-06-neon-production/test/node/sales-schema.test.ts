import { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";
import { migrate } from "../../scripts/migrate.ts";
import { seedCompany } from "../../scripts/seed-company.ts";

// A database of its own, built by the real migrations, because these tests write.
const url = Object.assign(new URL(process.env.TEST_DATABASE_URL!), { pathname: "/sales_schema" }).href;
let db: Client;

beforeAll(async () => {
	const server = new Client({ connectionString: process.env.TEST_DATABASE_URL! });
	await server.connect();
	await server.query("CREATE DATABASE sales_schema");
	await server.end();
	await migrate(url, "db/migrations");
	db = new Client({ connectionString: url });
	await db.connect();
});
afterAll(() => db.end());

const rows = async (sql: string) => (await db.query(sql)).rows;

describe("the move to normal form", () => {
	it("loses nothing: the totals are those counted while the sample data was made", async () => {
		expect(await rows(`
			SELECT count(DISTINCT order_id)::int AS orders, count(*)::int AS lines, sum(quantity * unit_price)::float AS revenue
			FROM public.order_items WHERE org_id = 'demo-company'`)).toEqual([{ orders: 128, lines: 310, revenue: 1991910 }]);
		expect(await rows(`SELECT (SELECT count(*) FROM customers)::int AS customers, (SELECT count(*) FROM categories)::int AS categories,
			(SELECT count(*) FROM products)::int AS products`)).toEqual([{ customers: 12, categories: 4, products: 15 }]);
	});

	it("gives the customer with two cities the newest one", async () => {
		expect(await rows("SELECT city FROM customers WHERE name = 'Rahat Superstore'")).toEqual([{ city: "Hyderabad" }]);
	});

	it("keeps the price each sale was made at, beside today's price", async () => {
		expect(await rows(`
			SELECT DISTINCT p.price::float AS now, i.unit_price::float AS charged
			FROM products p JOIN order_items i USING (org_id, product_id) WHERE p.name = 'Basmati Rice 5kg' ORDER BY charged`))
			.toEqual([{ now: 2300, charged: 2150 }, { now: 2300, charged: 2300 }]);
	});

	it("gives a new order a number nobody has", async () => {
		const [order] = await rows("INSERT INTO orders (org_id, customer_id, order_date) VALUES ('demo-company', 1, '2026-12-01') RETURNING order_id");
		expect(order.order_id).toBe(1129);
		await db.query("DELETE FROM orders WHERE org_id = 'demo-company' AND order_id = 1129");
	});
});

describe("the rules", () => {
	// Each test's changes are undone.
	beforeEach(async () => void (await db.query("BEGIN")));
	afterEach(async () => void (await db.query("ROLLBACK")));

	it.each([
		["an order line pointing at another company's order", "INSERT INTO order_items VALUES ('other-company', 1001, 1, 1, 10)", /foreign key/],
		["an order for another company's customer", "INSERT INTO orders (org_id, customer_id, order_date) VALUES ('other-company', 1, '2026-01-01')", /foreign key/],
		["a product in another company's category", "INSERT INTO products (org_id, category_id, name, price) VALUES ('other-company', 1, 'X', 1)", /foreign key/],
		["a quantity of zero", "UPDATE order_items SET quantity = 0", /check constraint/],
		["a negative price", "UPDATE products SET price = -1", /check constraint/],
		["two customers with one email", "INSERT INTO customers (org_id, name, email, city) VALUES ('demo-company', 'Copy', 'orders@rahat.example.com', 'Karachi')", /unique constraint/],
		["a customer with no city", "UPDATE customers SET city = NULL", /not-null constraint/],
		["deleting a product that was sold", "DELETE FROM products WHERE name = 'Saffron 10g'", /foreign key/],
	])("refuse %s", async (_what, sql, reason) => {
		await expect(db.query(sql)).rejects.toThrow(reason);
	});

	it("make the spreadsheet's three problems go away", async () => {
		// Update: a move is one row.
		expect((await db.query("UPDATE customers SET city = 'Sialkot' WHERE name = 'Bismillah Mart'")).rowCount).toBe(1);
		// Insert: a product can exist before anyone buys it.
		await db.query("INSERT INTO products (org_id, category_id, name, price) SELECT org_id, category_id, 'Almonds 500g', 1650 FROM categories WHERE name = 'Snacks'");
		// Delete: the only saffron order goes, and the product stays.
		await db.query("DELETE FROM orders WHERE order_id = 1071");
		expect(await rows("SELECT price::float FROM products WHERE name = 'Saffron 10g'")).toEqual([{ price: 3400 }]);
	});
});

describe("seeding a company", () => {
	const count = async (table: string, orgId: string) =>
		Number((await db.query(`SELECT count(*) FROM ${table} WHERE org_id = $1`, [orgId])).rows[0].count);

	it("copies every table into that company, once, and changes no other", async () => {
		await seedCompany(url, "personal-abc");
		for (const table of ["customers", "categories", "products", "orders", "order_items", "staging.flat_sales"]) {
			const demo = await count(table, "demo-company");
			expect(demo).toBeGreaterThan(0);
			expect(await count(table, "personal-abc")).toBe(demo);
		}
		await expect(seedCompany(url, "personal-abc")).rejects.toThrow(/already has customers/);
		expect(await count("orders", "demo-company")).toBe(128);
	});

	it("refuses the demo company itself, and anything that isn't a company ID", async () => {
		await expect(seedCompany(url, "demo-company")).rejects.toThrow(/isn't a company/);
		await expect(seedCompany(url, "x'; DROP TABLE orders; --")).rejects.toThrow(/isn't a company/);
	});
});
