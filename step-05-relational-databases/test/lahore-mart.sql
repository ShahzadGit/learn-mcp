-- A tiny company whose answers can be worked out by hand (see sales-tools.test.ts).
-- Its IDs are the same as Karachi Foods' on purpose: a query that forgets org_id mixes the two.
INSERT INTO categories VALUES ('lahore-mart', 1, 'Tools'), ('lahore-mart', 2, 'Paint');
INSERT INTO products (org_id, product_id, category_id, name, price) VALUES
	('lahore-mart', 1, 1, 'Hammer', 500), ('lahore-mart', 2, 2, 'Blue Paint', 1200), ('lahore-mart', 3, 1, 'Nails', 100);
INSERT INTO customers VALUES
	('lahore-mart', 1, 'Anarkali Hardware', 'a@example.com', 'Lahore'),
	('lahore-mart', 2, 'Gulberg Builders', 'g@example.com', 'Lahore'),
	('lahore-mart', 3, 'Kasur Repairs', 'k@example.com', 'Kasur');
INSERT INTO orders VALUES
	('lahore-mart', 1001, 1, '2026-01-10'), ('lahore-mart', 1002, 2, '2026-01-05'),
	('lahore-mart', 1003, 1, '2026-03-05'), ('lahore-mart', 1004, 3, '2026-03-15');
INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price) VALUES
	('lahore-mart', 1001, 1, 2, 400), ('lahore-mart', 1001, 3, 5, 100),   -- 800 + 500 = 1300
	('lahore-mart', 1002, 2, 1, 1200),                                    -- 1200
	('lahore-mart', 1003, 1, 1, 500), ('lahore-mart', 1003, 3, 10, 100),  -- 500 + 1000 = 1500
	('lahore-mart', 1004, 2, 3, 1200);                                    -- 3600, so 7600 in all

INSERT INTO staging.flat_sales VALUES
	('lahore-mart', 2, 1001, '2026-01-10', 'Anarkali Hardware', 'a@example.com', 'Sheikhupura', 'Hammer, Nails', 'Tools, Tools', '400, 100', '2, 5'),
	('lahore-mart', 3, 1002, '2026-01-05', 'Gulberg Builders', 'g@example.com', 'Lahore', 'Blue Paint', 'Paint', '1200', '1'),
	('lahore-mart', 4, 1003, '2026-03-05', 'Anarkali Hardware', 'a@example.com', 'Lahore', 'Hammer', 'Tools', '500', '1'),
	('lahore-mart', 5, 1003, '2026-03-05', 'Anarkali Hardware', 'a@example.com', 'Lahore', 'Nails', 'Tools', '100', '10'),
	('lahore-mart', 6, 1004, '2026-03-15', 'Kasur Repairs', 'k@example.com', 'Kasur', 'Blue Paint', 'Paint', '1200', '3');
