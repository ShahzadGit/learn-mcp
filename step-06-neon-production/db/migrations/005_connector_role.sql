-- The role the Worker connects as. It can read and change sales rows, and nothing else: it can't create, alter or
-- drop a table, and it can't skip row-level security. The owner role keeps running the migrations.
--
-- Made here in SQL, not in the Neon console: a role made there joins neon_superuser and gets BYPASSRLS, which
-- skips every policy. It has no password yet, because this file is in Git. Set one by hand on each branch.

DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sales_connector') THEN
		CREATE ROLE sales_connector LOGIN NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
	END IF;

	-- A role belongs to the whole Postgres server, not to one database, so it may have been here already.
	-- Stop if that one has more power than it should, or gets some from a role it is a member of.
	IF EXISTS (
		SELECT 1 FROM pg_roles r WHERE r.rolname = 'sales_connector' AND (
			r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication
			OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid)
		)
	) THEN
		RAISE EXCEPTION 'sales_connector already exists with too much power. Drop it, then run this again.';
	END IF;
END
$$;

-- USAGE lets the role look inside a schema. It doesn't include CREATE.
GRANT USAGE ON SCHEMA public, staging TO sales_connector;

-- Rows only. TRUNCATE is left out on purpose: it empties a table without asking row-level security.
-- schema_migrations is left out too, because the server has no reason to see it.
GRANT SELECT, INSERT, UPDATE, DELETE
	ON public.customers, public.categories, public.products, public.orders, public.order_items
	TO sales_connector;

-- The old spreadsheet is history: compare_designs reads it, and nobody changes it.
GRANT SELECT ON staging.flat_sales TO sales_connector;
