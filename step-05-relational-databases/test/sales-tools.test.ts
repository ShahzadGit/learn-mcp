import { beforeAll, describe, expect, it } from "vite-plus/test";
import { QUESTION_NAMES, QUESTIONS } from "../src/sales/questions.ts";
import { applyMigration } from "./auth-db.ts";
import { connect, type Connection } from "./connect.ts";
import { addMember } from "./tokens.ts";
import { warmUp } from "./warm-up.ts";

let karachi: Connection, lahore: Connection, empty: Connection;
beforeAll(async () => {
	await Promise.all([applyMigration(), warmUp()]);
	await addMember("ali", "karachi-foods", "member");
	await addMember("omar", "lahore-mart", "admin");
	await addMember("zara", "new-company", "admin");
	[karachi, lahore, empty] = await Promise.all([connect("ali", "karachi-foods"), connect("omar", "lahore-mart"), connect("zara", "new-company")]);
});
const ask = async (who: Connection, question: string, args: object = {}) => {
	const result = await who.call("answer_business_question", { question, ...args });
	expect(result.isError, result.content[0]!.text).toBeFalsy();
	return result.structuredContent.rows;
};

describe("the tool list", () => {
	it("has only read-only tools, and none that accepts SQL, a company or a user", async () => {
		const { tools } = await karachi.rpc("tools/list");
		expect(tools.map((t: any) => t.name).sort()).toEqual(["answer_business_question", "compare_designs", "describe_schema", "list_company_members"]);
		for (const tool of tools) {
			expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
			expect(Object.keys(tool.inputSchema.properties ?? {}).filter((name) => /sql|query|org|company|user|tenant/i.test(name))).toEqual([]);
		}
	});
});

// Worked out by hand from the rows in lahore-mart.sql.
const ANSWERS: Record<string, unknown[]> = {
	monthly_revenue: [{ month: "2026-03", orders: 2, revenue: 5100 }, { month: "2026-01", orders: 2, revenue: 2500 }],
	top_products: [
		{ product: "Blue Paint", category: "Paint", units_sold: 4, revenue: 4800 },
		{ product: "Nails", category: "Tools", units_sold: 15, revenue: 1500 },
		{ product: "Hammer", category: "Tools", units_sold: 3, revenue: 1300 },
	],
	best_customers: [
		{ customer: "Kasur Repairs", city: "Kasur", orders: 1, revenue: 3600 },
		{ customer: "Anarkali Hardware", city: "Lahore", orders: 2, revenue: 2800 },
		{ customer: "Gulberg Builders", city: "Lahore", orders: 1, revenue: 1200 },
	],
	revenue_by_category: [
		{ category: "Paint", units_sold: 4, revenue: 4800, share_percent: 63.2 },
		{ category: "Tools", units_sold: 18, revenue: 2800, share_percent: 36.8 },
	],
	revenue_by_city: [{ city: "Lahore", customers: 2, orders: 3, revenue: 4000 }, { city: "Kasur", customers: 1, orders: 1, revenue: 3600 }],
	average_order_value: [{ orders: 4, revenue: 7600, average_order_value: 1900 }],
	recent_orders: [
		{ order_id: 1004, order_date: "2026-03-15", customer: "Kasur Repairs", products: 1, total: 3600 },
		{ order_id: 1003, order_date: "2026-03-05", customer: "Anarkali Hardware", products: 2, total: 1500 },
		{ order_id: 1001, order_date: "2026-01-10", customer: "Anarkali Hardware", products: 2, total: 1300 },
		{ order_id: 1002, order_date: "2026-01-05", customer: "Gulberg Builders", products: 1, total: 1200 },
	],
	inactive_customers: [{ customer: "Gulberg Builders", city: "Lahore", last_order: "2026-01-05" }],
	price_changes: [{ product: "Hammer", first_price: 400, last_price: 500, change_percent: 25 }],
	products_bought_together: [{ product_a: "Hammer", product_b: "Nails", orders_together: 2 }],
};

describe("answer_business_question", () => {
	it.each(QUESTION_NAMES)("%s matches the answer worked out by hand", async (question) => {
		expect(await ask(lahore, question)).toEqual(ANSWERS[question]);
	});

	it("gives the big company the totals counted while its data was made", async () => {
		expect(await ask(karachi, "average_order_value")).toMatchObject([{ orders: 128, revenue: 1991910 }]);
		const months = await ask(karachi, "monthly_revenue");
		expect(months).toHaveLength(12);
		expect(months.reduce((sum: number, m: { revenue: number }) => sum + m.revenue, 0)).toBe(1991910);
	});

	it("includes both the first and the last day asked for", async () => {
		const orders = await ask(lahore, "recent_orders", { from: "2026-01-10", to: "2026-03-05" });
		expect(orders.map((o: { order_id: number }) => o.order_id)).toEqual([1003, 1001]);
		expect(await ask(lahore, "inactive_customers", { from: "2026-03-01", to: "2026-03-10" })).toHaveLength(2);
	});

	it("says when there are more rows than it returned", async () => {
		const { structuredContent } = await lahore.call("answer_business_question", { question: "top_products", limit: 1 });
		expect(structuredContent).toMatchObject({ hasMore: true, rows: [{ product: "Blue Paint" }] });
		expect((await lahore.call("answer_business_question", { question: "top_products", limit: 3 })).structuredContent.hasMore).toBe(false);
	});

	it("says which dates have sales when the ones asked for don't", async () => {
		const result = await lahore.call("answer_business_question", { question: "top_products", from: "2020-01-01", to: "2020-12-31" });
		expect(result.structuredContent.rows).toEqual([]);
		expect(result.content[0]!.text).toContain("from 2026-01-05 to 2026-03-15");
	});

	it.each([
		["SQL instead of a question", { question: "SELECT * FROM customers" }],
		["a name every object has", { question: "constructor" }],
		["a date that isn't one", { question: "top_products", from: "2026-02-30" }],
		["SQL in a date", { question: "top_products", from: "2026-01-01' OR '1'='1" }],
		["dates the wrong way round", { question: "top_products", from: "2026-03-01", to: "2026-01-01" }],
		["too many rows", { question: "top_products", limit: 1000 }],
	])("refuses %s", async (_what, args) => {
		expect((await lahore.call("answer_business_question", args)).isError).toBe(true);
	});
});

describe("describe_schema", () => {
	it("shows the real design, with this company's row counts and no sales records", async () => {
		const result = await lahore.call("describe_schema");
		const { tables } = result.structuredContent;
		expect(tables.map((t: any) => [t.name, t.yourRows])).toEqual([["customers", 3], ["categories", 2], ["products", 3], ["orders", 4], ["order_items", 6]]);
		const orders = tables.find((t: any) => t.name === "orders");
		expect(orders.columns).toContainEqual({ name: "order_date", type: "date", required: true });
		expect(orders.keys).toEqual(["PRIMARY KEY (org_id, order_id)", "FOREIGN KEY (org_id, customer_id) REFERENCES customers(org_id, customer_id)"]);
		expect(JSON.stringify(result)).not.toMatch(/Anarkali|schema_migrations/);
	});
});

describe("compare_designs", () => {
	it("finds what the spreadsheet gets wrong, and why", async () => {
		const { structuredContent } = await lahore.call("compare_designs");
		expect(structuredContent).toEqual({
			question: "revenue_by_city", currency: "PKR",
			cities: [
				{ city: "Lahore", spreadsheet: 2700, database: 4000, difference: -1300 },
				{ city: "Kasur", spreadsheet: 3600, database: 3600, difference: 0 },
				{ city: "Sheikhupura", spreadsheet: 0, database: 0, difference: 0 },
			],
			crowdedRows: { count: 1, revenueMissed: 1300 },
			contradictions: [{
				customer: "Anarkali Hardware", cityInDatabase: "Lahore",
				cities: [{ city: "Lahore", rows: 2, newestOrder: "2026-03-05" }, { city: "Sheikhupura", rows: 1, newestOrder: "2026-01-10" }],
			}],
			soldOnce: [],
		});
	});

	it("explains the demo data's customer with two cities", async () => {
		const result = await karachi.call("compare_designs");
		expect(result.structuredContent.contradictions).toMatchObject([{ customer: "Rahat Superstore", cityInDatabase: "Hyderabad", cities: [{ city: "Hyderabad", rows: 17 }, { city: "Karachi", rows: 22 }] }]);
		expect(result.structuredContent.soldOnce).toEqual(["Saffron 10g"]);
	});
});

describe("between companies", () => {
	const everyCall: [string, Record<string, unknown>][] = [
		["describe_schema", {}], ["compare_designs", {}],
		...QUESTION_NAMES.map((question): [string, Record<string, unknown>] => ["answer_business_question", { question, limit: 50 }]),
	];

	it.each(everyCall)("%s %o ignores a company named in the arguments, and shows a new company nothing", async (tool, args) => {
		const own = await lahore.call(tool, args);
		expect(await lahore.call(tool, { ...args, orgId: "karachi-foods", org_id: "karachi-foods" })).toEqual(own);
		expect(JSON.stringify(own)).not.toMatch(/Rahat|Saffron|Basmati|Karachi|demo-company/);

		const nothing = await empty.call(tool, args);
		expect(nothing.isError).toBeFalsy();
		expect(JSON.stringify(nothing)).not.toMatch(/Rahat|Saffron|Basmati|Anarkali|Hammer|Paint/);
		if (tool === "answer_business_question") expect(nothing.structuredContent.rows).toEqual([]);
	});

	it("every question's SQL names the caller's company", () => {
		for (const name of QUESTION_NAMES) expect(QUESTIONS[name].sql, name).toContain("org_id = $1");
	});
});
