-- 2NF: every fact depends on the whole key, not on part of it.
-- The key of sales_1nf is (org_id, order_id, product_name). These columns need only half of it:
--   order_date, customer_name, customer_email, customer_city   depend on the order alone
--   category, and the product's price in today's catalog       depend on the product alone
-- quantity and the price charged need both halves, so they stay on the order line.

CREATE TABLE staging.orders_2nf (
	org_id         text    NOT NULL,
	order_id       integer NOT NULL,
	order_date     date    NOT NULL,
	customer_name  text    NOT NULL,
	customer_email text    NOT NULL,
	customer_city  text    NOT NULL,
	PRIMARY KEY (org_id, order_id)
);
-- If one order named two dates or two cities, DISTINCT would give two rows and the primary key would refuse them.
INSERT INTO staging.orders_2nf
SELECT DISTINCT org_id, order_id, order_date, customer_name, customer_email, customer_city FROM staging.sales_1nf;

CREATE TABLE staging.products_2nf (
	org_id       text          NOT NULL,
	product_name text          NOT NULL,
	category     text          NOT NULL,
	price        numeric(12,2) NOT NULL, -- the price now
	PRIMARY KEY (org_id, product_name)
);
-- The spreadsheet has no price list, so the price on a product's newest sale counts as its price now.
INSERT INTO staging.products_2nf
SELECT DISTINCT ON (org_id, product_name) org_id, product_name, category, unit_price
FROM staging.sales_1nf
ORDER BY org_id, product_name, order_date DESC, order_id DESC;

CREATE TABLE staging.order_items_2nf (
	org_id       text          NOT NULL,
	order_id     integer       NOT NULL,
	product_name text          NOT NULL,
	quantity     integer       NOT NULL,
	unit_price   numeric(12,2) NOT NULL, -- the price on the day of the sale
	PRIMARY KEY (org_id, order_id, product_name)
);
INSERT INTO staging.order_items_2nf
SELECT org_id, order_id, product_name, quantity, unit_price FROM staging.sales_1nf;
