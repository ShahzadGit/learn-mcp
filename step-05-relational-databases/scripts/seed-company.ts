import { Client } from "pg";
import { directUrl } from "./migrate.ts";
import { connectionStringFor } from "./target.ts";

const DEMO = "demo-company";

/** Copies all the demo company's sales into another company, so the people in it have data to ask about. */
export async function seedCompany(connectionString: string, orgId: string): Promise<void> {
	// The same rule as the company ID in a verified token (src/auth/caller.ts).
	if (!/^[A-Za-z0-9_-]+$/.test(orgId) || orgId === DEMO) throw new Error(`"${orgId}" isn't a company that can be seeded.`);

	const db = new Client({ connectionString: directUrl(connectionString), connectionTimeoutMillis: 20_000 });
	db.on("error", (error) => console.error("Connection error:", error.message));
	try {
		await db.connect();
		await db.query("BEGIN"); // all of it or none of it: closing without COMMIT undoes everything

		const { rowCount } = await db.query("SELECT 1 FROM public.customers WHERE org_id = $1 LIMIT 1", [orgId]);
		if (rowCount) throw new Error(`${orgId} already has customers, so nothing was copied.`);

		// The IDs are copied as they are. They can't clash, because the company is part of every key.
		// Tables that others point at come first.
		const copy = (sql: string) => db.query(sql, [orgId, DEMO]);
		await copy(`INSERT INTO public.customers (org_id, customer_id, name, email, city)
			SELECT $1, customer_id, name, email, city FROM public.customers WHERE org_id = $2`);
		await copy(`INSERT INTO public.categories (org_id, category_id, name)
			SELECT $1, category_id, name FROM public.categories WHERE org_id = $2`);
		await copy(`INSERT INTO public.products (org_id, product_id, category_id, name, price)
			SELECT $1, product_id, category_id, name, price FROM public.products WHERE org_id = $2`);
		await copy(`INSERT INTO public.orders (org_id, order_id, customer_id, order_date)
			SELECT $1, order_id, customer_id, order_date FROM public.orders WHERE org_id = $2`);
		await copy(`INSERT INTO public.order_items (org_id, order_id, product_id, quantity, unit_price)
			SELECT $1, order_id, product_id, quantity, unit_price FROM public.order_items WHERE org_id = $2`);
		// The old spreadsheet too, for compare_designs.
		await copy(`INSERT INTO staging.flat_sales
				(org_id, sheet_row, order_id, order_date, customer_name, customer_email, customer_city, product_name, category, unit_price, quantity)
			SELECT $1, sheet_row, order_id, order_date, customer_name, customer_email, customer_city, product_name, category, unit_price, quantity
			FROM staging.flat_sales WHERE org_id = $2`);
		await db.query("COMMIT");
	} finally {
		await db.end().catch(() => {});
	}
}

// npm run db:seed -- <company id>            into the dev branch
// npm run db:seed -- <company id> step-05    into the live branch
if (import.meta.main) {
	const [orgId, target = "dev"] = process.argv.slice(2);
	try {
		if (!orgId) throw new Error("Say which company: npm run db:seed -- <company id>");
		await seedCompany(await connectionStringFor(target), orgId);
		console.log(`Copied the demo sales into ${orgId} on ${target}.`);
	} catch (error) {
		console.error((error as Error).message);
		process.exitCode = 1;
	}
}
