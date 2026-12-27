-- 1NF: each cell holds one value.
-- Broken by product_name, category, unit_price and quantity, which hold lists on some rows
-- ('Cooking Oil 5L, Tissue Box x5' and '2950, 690'). Each product now gets a row of its own.
-- The staging tables made here and in 003 are stepping stones. 004 removes them.

CREATE TABLE staging.sales_1nf (
	org_id         text          NOT NULL,
	order_id       integer       NOT NULL,
	product_name   text          NOT NULL,
	order_date     date          NOT NULL,
	customer_name  text          NOT NULL,
	customer_email text          NOT NULL,
	customer_city  text          NOT NULL,
	category       text          NOT NULL,
	unit_price     numeric(12,2) NOT NULL, -- a real number at last: exact, so money never gets rounding errors
	quantity       integer       NOT NULL,
	PRIMARY KEY (org_id, order_id, product_name)
);

-- string_to_array cuts a cell at its commas. unnest turns the four lists into rows, matching them by position.
-- If the lists had different lengths, the gaps would be NULL, and NOT NULL would stop the migration.
INSERT INTO staging.sales_1nf
	(org_id, order_id, product_name, order_date, customer_name, customer_email, customer_city, category, unit_price, quantity)
SELECT f.org_id, f.order_id, line.product_name, f.order_date, f.customer_name, f.customer_email, f.customer_city,
       line.category, line.unit_price::numeric, line.quantity::integer
FROM staging.flat_sales AS f
CROSS JOIN LATERAL unnest(
	string_to_array(f.product_name, ', '),
	string_to_array(f.category, ', '),
	string_to_array(f.unit_price, ', '),
	string_to_array(f.quantity, ', ')
) AS line (product_name, category, unit_price, quantity);
