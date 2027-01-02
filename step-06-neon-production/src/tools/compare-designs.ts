import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Caller } from "../auth/caller.ts";
import { withSalesDb } from "../db/client.ts";
import { withErrorHandling } from "./errors.ts";

const Output = z.object({
	question: z.literal("revenue_by_city"),
	currency: z.literal("PKR"),
	cities: z
		.array(z.object({ city: z.string(), spreadsheet: z.number(), database: z.number(), difference: z.number() }))
		.describe("Revenue per city from each design. difference is spreadsheet minus database."),
	crowdedRows: z
		.object({ count: z.number(), revenueMissed: z.number() })
		.describe("Spreadsheet rows with several products in one cell. Their prices can't be added up, so the spreadsheet's totals miss them."),
	contradictions: z
		.array(z.object({ customer: z.string(), cities: z.array(z.object({ city: z.string(), rows: z.number(), newestOrder: z.string() })), cityInDatabase: z.string() }))
		.describe("Update anomaly: customers the spreadsheet puts in more than one city."),
	soldOnce: z.array(z.string()).describe("Delete anomaly: products in one order only (up to 10). Deleting that order from the spreadsheet would erase the product."),
});

// A spreadsheet cell that holds one plain number, not a list like '2950, 690'.
const ONE_NUMBER = String.raw`'^\d+(\.\d+)?$'`;

export function registerCompareDesigns(server: McpServer, { orgId }: Caller): void {
	server.registerTool(
		"compare_designs",
		{
			title: "Compare the old spreadsheet with the database",
			description:
				"Answers one question, revenue by city, from both the signed-in user's old sales spreadsheet and the normalized database, and shows where they disagree and why: customers listed in two cities, cells holding several products, and products that one deletion would erase. Use this when the user asks why the old spreadsheet was wrong, why a customer had two different cities, or why the data was reorganised. For ordinary sales figures, use answer_business_question.",
			inputSchema: z.object({}),
			outputSchema: Output,
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
		},
		withErrorHandling("compare_designs", async () => {
			const found = await withSalesDb(async (db) => ({
				cities: (await db.query(
					`WITH spreadsheet AS (
						SELECT customer_city AS city,
						       coalesce(sum(CASE WHEN unit_price ~ ${ONE_NUMBER} AND quantity ~ ${ONE_NUMBER} THEN unit_price::numeric * quantity::numeric END), 0) AS revenue
						FROM staging.flat_sales WHERE org_id = $1 GROUP BY customer_city
					), normalized AS (
						SELECT c.city, sum(i.quantity * i.unit_price) AS revenue
						FROM orders o JOIN order_items i USING (org_id, order_id) JOIN customers c USING (org_id, customer_id)
						WHERE o.org_id = $1 GROUP BY c.city
					)
					SELECT city, coalesce(s.revenue, 0)::float8 AS spreadsheet, coalesce(n.revenue, 0)::float8 AS database,
					       (coalesce(s.revenue, 0) - coalesce(n.revenue, 0))::float8 AS difference
					FROM spreadsheet s FULL JOIN normalized n USING (city) ORDER BY database DESC, city`, [orgId],
				)).rows,
				crowdedRows: (await db.query(
					// unnest matches the two lists by position: the first price with the first quantity.
					`SELECT count(DISTINCT f.sheet_row)::int AS count, coalesce(sum(line.price::numeric * line.quantity::numeric), 0)::float8 AS "revenueMissed"
					 FROM staging.flat_sales f
					 CROSS JOIN LATERAL unnest(string_to_array(f.unit_price, ', '), string_to_array(f.quantity, ', ')) AS line (price, quantity)
					 WHERE f.org_id = $1 AND f.unit_price !~ ${ONE_NUMBER}`, [orgId],
				)).rows[0],
				contradictions: (await db.query(
					`WITH per_city AS (
						SELECT customer_email, customer_city, count(*)::int AS rows, max(order_date) AS newest
						FROM staging.flat_sales WHERE org_id = $1 GROUP BY customer_email, customer_city
					)
					SELECT c.name AS customer, c.city AS "cityInDatabase",
					       json_agg(json_build_object('city', p.customer_city, 'rows', p.rows, 'newestOrder', p.newest) ORDER BY p.newest DESC) AS cities
					FROM per_city p JOIN customers c ON c.org_id = $1 AND c.email = p.customer_email
					GROUP BY c.customer_id, c.name, c.city HAVING count(*) > 1 ORDER BY c.name LIMIT 20`, [orgId],
				)).rows,
				soldOnce: (await db.query<{ name: string }>(
					`SELECT p.name FROM products p JOIN order_items i USING (org_id, product_id)
					 WHERE p.org_id = $1 GROUP BY p.product_id, p.name HAVING count(*) = 1 ORDER BY p.name LIMIT 10`, [orgId],
				)).rows.map((row) => row.name),
			}));
			const result = Output.parse({ question: "revenue_by_city", currency: "PKR", ...found });
			if (!result.cities.length) return { content: [{ type: "text", text: "This company has no sales data yet." }], structuredContent: result };

			const text = [
				"Revenue by city in PKR (city | spreadsheet | database | difference):",
				...result.cities.map((c) => `${c.city} | ${c.spreadsheet} | ${c.database} | ${c.difference}`),
				`${result.crowdedRows.count} spreadsheet row(s) hold several products in one cell, so ${result.crowdedRows.revenueMissed} is missing from its totals.`,
				...result.contradictions.map(
					(c) => `${c.customer} is in ${c.cities.length} cities in the spreadsheet: ${c.cities.map((x) => `${x.city} (${x.rows} rows, newest ${x.newestOrder})`).join(", ")}. The city was copied onto every row and only some were changed. The database stores it once: ${c.cityInDatabase}.`,
				),
				...(result.soldOnce.length ? [`Sold in one order only, so deleting that order from the spreadsheet would erase the product: ${result.soldOnce.join(", ")}.`] : []),
			].join("\n");
			return { content: [{ type: "text", text }], structuredContent: result };
		}),
	);
}
