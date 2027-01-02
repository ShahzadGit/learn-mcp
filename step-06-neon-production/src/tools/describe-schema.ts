import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Caller } from "../auth/caller.ts";
import { withSalesDb } from "../db/client.ts";
import { withErrorHandling } from "./errors.ts";

// What each table is for, in the order a person would explain them. A table that isn't listed here is never shown.
const TABLES: Record<string, string> = {
	customers: "The shops that buy. Each customer's city is stored once, here.",
	categories: "Groups of products.",
	products: "What is for sale, with today's price.",
	orders: "One row per order: who bought, and when.",
	order_items: "The products in each order. unit_price is a copy on purpose: the price charged that day, which must not change when products.price does.",
};

const Output = z.object({
	tables: z.array(
		z.object({
			name: z.string(),
			purpose: z.string(),
			yourRows: z.number().describe("How many rows belong to the signed-in user's company."),
			columns: z.array(z.object({ name: z.string(), type: z.string(), required: z.boolean() })),
			keys: z.array(z.string()).describe("The primary key, the foreign keys (links to other tables) and the unique columns."),
		}),
	),
});

export function registerDescribeSchema(server: McpServer, { orgId }: Caller): void {
	server.registerTool(
		"describe_schema",
		{
			title: "Describe the sales database",
			description:
				"Shows how the sales database is designed: its tables, columns, primary keys and foreign keys, and how many rows the signed-in user's company has in each. Use this when the user asks how their data is organised, what is stored, or how tables relate. It returns no sales records: for figures, use answer_business_question. Every table has org_id, the company that owns the row.",
			inputSchema: z.object({}),
			outputSchema: Output,
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
		},
		withErrorHandling("describe_schema", async () => {
			const names = Object.keys(TABLES);
			// Read from Postgres's own catalog, so the answer is the design as it really is, not as we remember it.
			const { columns, keys, counts } = await withSalesDb(async (db) => ({
				columns: (await db.query<{ table: string; name: string; type: string; required: boolean }>(
					`SELECT table_name AS "table", column_name AS name, data_type AS type, is_nullable = 'NO' AS required
					 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY($1) ORDER BY ordinal_position`, [names],
				)).rows,
				keys: (await db.query<{ table: string; definition: string }>(
					`SELECT t.relname AS "table", pg_get_constraintdef(k.oid) AS definition
					 FROM pg_constraint k JOIN pg_class t ON t.oid = k.conrelid
					 WHERE k.connamespace = 'public'::regnamespace AND k.contype IN ('p', 'f', 'u') AND t.relname = ANY($1)
					 ORDER BY array_position(ARRAY['p', 'f', 'u'], k.contype::text), k.conname`, [names],
				)).rows,
				counts: (await db.query<Record<string, number>>(
					`SELECT (SELECT count(*) FROM customers   WHERE org_id = $1)::int AS customers,
					        (SELECT count(*) FROM categories  WHERE org_id = $1)::int AS categories,
					        (SELECT count(*) FROM products    WHERE org_id = $1)::int AS products,
					        (SELECT count(*) FROM orders      WHERE org_id = $1)::int AS orders,
					        (SELECT count(*) FROM order_items WHERE org_id = $1)::int AS order_items`, [orgId],
				)).rows[0]!,
			}));

			const tables = names.map((name) => ({
				name,
				purpose: TABLES[name]!,
				yourRows: counts[name]!,
				columns: columns.filter((c) => c.table === name).map(({ name, type, required }) => ({ name, type, required })),
				keys: keys.filter((k) => k.table === name).map((k) => k.definition),
			}));
			const text = tables
				.map((t) => `${t.name} (${t.yourRows} rows): ${t.purpose}\n  columns: ${t.columns.map((c) => `${c.name} ${c.type}`).join(", ")}\n  ${t.keys.join("\n  ")}`)
				.join("\n");
			return { content: [{ type: "text", text }], structuredContent: { tables } };
		}),
	);
}
