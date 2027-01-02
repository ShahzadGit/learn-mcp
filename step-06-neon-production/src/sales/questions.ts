/**
 * The ten questions the model may ask, each with SQL written and reviewed by us. The model picks a NAME;
 * it never sends SQL. Every query takes the same four parameters:
 *   $1 the caller's company (from the verified token)   $2 first day or null   $3 last day or null   $4 how many rows
 * Joins match on org_id as well as the ID, because two companies can both have, say, a customer 1.
 */

// The company's orders (o) in the period. A fixed piece of SQL, never built from input.
const IN_PERIOD = `o.org_id = $1 AND ($2::date IS NULL OR o.order_date >= $2) AND ($3::date IS NULL OR o.order_date <= $3)`;

type Question = { answers: string; sql: string };

export const QUESTIONS = {
	monthly_revenue: {
		answers: "revenue and number of orders per month, newest month first",
		sql: `
			SELECT to_char(o.order_date, 'YYYY-MM') AS month, count(DISTINCT o.order_id)::int AS orders,
			       sum(i.quantity * i.unit_price)::float8 AS revenue
			FROM orders o JOIN order_items i USING (org_id, order_id)
			WHERE ${IN_PERIOD}
			GROUP BY month ORDER BY month DESC LIMIT $4`,
	},
	top_products: {
		answers: "products with the most revenue, with units sold",
		sql: `
			SELECT p.name AS product, c.name AS category, sum(i.quantity)::int AS units_sold,
			       sum(i.quantity * i.unit_price)::float8 AS revenue
			FROM orders o JOIN order_items i USING (org_id, order_id)
			JOIN products p USING (org_id, product_id) JOIN categories c USING (org_id, category_id)
			WHERE ${IN_PERIOD}
			GROUP BY p.product_id, p.name, c.name ORDER BY revenue DESC, product LIMIT $4`,
	},
	best_customers: {
		answers: "customers who bought the most, by revenue",
		sql: `
			SELECT c.name AS customer, c.city, count(DISTINCT o.order_id)::int AS orders,
			       sum(i.quantity * i.unit_price)::float8 AS revenue
			FROM orders o JOIN order_items i USING (org_id, order_id) JOIN customers c USING (org_id, customer_id)
			WHERE ${IN_PERIOD}
			GROUP BY c.customer_id, c.name, c.city ORDER BY revenue DESC, customer LIMIT $4`,
	},
	revenue_by_category: {
		answers: "revenue per product category, with its share of the total",
		sql: `
			SELECT c.name AS category, sum(i.quantity)::int AS units_sold, sum(i.quantity * i.unit_price)::float8 AS revenue,
			       round(100 * sum(i.quantity * i.unit_price) / nullif(sum(sum(i.quantity * i.unit_price)) OVER (), 0), 1)::float8 AS share_percent
			FROM orders o JOIN order_items i USING (org_id, order_id)
			JOIN products p USING (org_id, product_id) JOIN categories c USING (org_id, category_id)
			WHERE ${IN_PERIOD}
			GROUP BY c.category_id, c.name ORDER BY revenue DESC, category LIMIT $4`,
	},
	revenue_by_city: {
		answers: "revenue per city, using the city each customer is in now",
		sql: `
			SELECT c.city, count(DISTINCT c.customer_id)::int AS customers, count(DISTINCT o.order_id)::int AS orders,
			       sum(i.quantity * i.unit_price)::float8 AS revenue
			FROM orders o JOIN order_items i USING (org_id, order_id) JOIN customers c USING (org_id, customer_id)
			WHERE ${IN_PERIOD}
			GROUP BY c.city ORDER BY revenue DESC, c.city LIMIT $4`,
	},
	average_order_value: {
		answers: "number of orders, total revenue and the average value of an order",
		sql: `
			SELECT count(DISTINCT o.order_id)::int AS orders, sum(i.quantity * i.unit_price)::float8 AS revenue,
			       round(sum(i.quantity * i.unit_price) / count(DISTINCT o.order_id), 2)::float8 AS average_order_value
			FROM orders o JOIN order_items i USING (org_id, order_id)
			WHERE ${IN_PERIOD}
			HAVING count(*) > 0 LIMIT $4`,
	},
	recent_orders: {
		answers: "the newest orders, with customer, number of products and total",
		sql: `
			SELECT o.order_id, o.order_date::text AS order_date, c.name AS customer, count(*)::int AS products,
			       sum(i.quantity * i.unit_price)::float8 AS total
			FROM orders o JOIN order_items i USING (org_id, order_id) JOIN customers c USING (org_id, customer_id)
			WHERE ${IN_PERIOD}
			GROUP BY o.order_id, o.order_date, c.name ORDER BY o.order_date DESC, o.order_id DESC LIMIT $4`,
	},
	inactive_customers: {
		answers: "customers with NO order in the period (without dates: the 60 days up to the company's newest order)",
		sql: `
			WITH period AS (
				SELECT coalesce($2::date, max(order_date) - 59) AS first_day, coalesce($3::date, max(order_date)) AS last_day
				FROM orders WHERE org_id = $1
			)
			SELECT c.name AS customer, c.city,
			       (SELECT max(o.order_date)::text FROM orders o WHERE o.org_id = c.org_id AND o.customer_id = c.customer_id) AS last_order
			FROM customers c CROSS JOIN period
			WHERE c.org_id = $1 AND NOT EXISTS (
				SELECT 1 FROM orders o
				WHERE o.org_id = c.org_id AND o.customer_id = c.customer_id AND o.order_date BETWEEN first_day AND last_day
			)
			ORDER BY last_order NULLS FIRST, customer LIMIT $4`,
	},
	price_changes: {
		answers: "products whose selling price changed between their first and last sale in the period",
		sql: `
			WITH ends AS (
				SELECT DISTINCT i.product_id,
				       first_value(i.unit_price) OVER (PARTITION BY i.product_id ORDER BY o.order_date, o.order_id) AS first_price,
				       first_value(i.unit_price) OVER (PARTITION BY i.product_id ORDER BY o.order_date DESC, o.order_id DESC) AS last_price
				FROM orders o JOIN order_items i USING (org_id, order_id)
				WHERE ${IN_PERIOD}
			)
			SELECT p.name AS product, first_price::float8 AS first_price, last_price::float8 AS last_price,
			       round(100 * (last_price - first_price) / nullif(first_price, 0), 1)::float8 AS change_percent
			FROM ends JOIN products p ON p.org_id = $1 AND p.product_id = ends.product_id
			WHERE first_price <> last_price ORDER BY change_percent DESC, product LIMIT $4`,
	},
	products_bought_together: {
		answers: "pairs of products that most often appear in the same order",
		// a.product_id < b.product_id counts each pair once, and never pairs a product with itself.
		sql: `
			SELECT pa.name AS product_a, pb.name AS product_b, count(*)::int AS orders_together
			FROM orders o
			JOIN order_items a USING (org_id, order_id)
			JOIN order_items b ON b.org_id = o.org_id AND b.order_id = o.order_id AND a.product_id < b.product_id
			JOIN products pa ON pa.org_id = o.org_id AND pa.product_id = a.product_id
			JOIN products pb ON pb.org_id = o.org_id AND pb.product_id = b.product_id
			WHERE ${IN_PERIOD}
			GROUP BY a.product_id, b.product_id, pa.name, pb.name
			ORDER BY orders_together DESC, product_a, product_b LIMIT $4`,
	},
} satisfies Record<string, Question>;

export type QuestionName = keyof typeof QUESTIONS;
export const QUESTION_NAMES = Object.keys(QUESTIONS) as [QuestionName, ...QuestionName[]];
