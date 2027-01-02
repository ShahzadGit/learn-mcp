import { expect, it } from "vite-plus/test";
import { withSalesDb } from "../src/db/client.ts";

const query = (sql: string) => withSalesDb(async (db) => (await db.query(sql)).rows);

// These totals were counted while the sample data was being made, not read back from the database.
it("loads the whole spreadsheet", async () => {
	const [totals] = await query(`
		SELECT count(*)::int AS rows, count(DISTINCT order_id)::int AS orders, count(DISTINCT customer_email)::int AS customers,
		       count(*) FILTER (WHERE product_name LIKE '%, %')::int AS crowded
		FROM staging.flat_sales WHERE org_id = 'demo-company'`);
	expect(totals).toEqual({ rows: 299, orders: 128, customers: 12, crowded: 5 });
});

it("has the contradiction the later steps explain: one customer in two cities", async () => {
	const rows = await query(`
		SELECT customer_name, array_agg(DISTINCT customer_city ORDER BY customer_city) AS cities
		FROM staging.flat_sales WHERE org_id = 'demo-company'
		GROUP BY customer_name HAVING count(DISTINCT customer_city) > 1`);
	expect(rows).toEqual([{ customer_name: "Rahat Superstore", cities: ["Hyderabad", "Karachi"] }]);
});
