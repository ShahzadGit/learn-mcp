Live MCP URL: https://learn-mcp-step-05.shahzad-btm.workers.dev/mcp

# Step 05 notes: Relational Databases and Normal Forms with Neon

Route:
Hours: in class ___ · at home ___ · total ___

## What I built and how to run it

## My decisions

## From spreadsheet to third normal form

The old spreadsheet, `staging.flat_sales`, has one row per order line and repeats the customer and product on each one. That causes three problems, all seen on the Neon `dev` branch:

| Problem | What happened |
| --- | --- |
| Update anomaly | Bismillah Mart's city is on 66 rows. Changing only 20 of them left it in two cities. |
| Insert anomaly | "Almonds 500g" couldn't be added before somebody ordered it. |
| Delete anomaly | Deleting order 1071 also erased saffron's price and category. |

**1NF: one value per cell** (`002_first_normal_form.sql`)

- Broken by: `product_name`, `category`, `unit_price` and `quantity`, which hold lists on five rows (`'2950, 690'`).
- Fix: one row per product, so 299 rows became 310. Price and quantity became real numbers. Key: `(org_id, order_id, product_name)`.

**2NF: every fact depends on the whole key** (`003_second_normal_form.sql`)

- Broken by: `order_date` and the customer columns, which depend only on the order, and `category` and the catalog price, which depend only on the product.
- Fix: separate orders, products and order lines.

**3NF: no fact depends on a column that isn't the key** (`004_third_normal_form.sql`)

- Broken by: the customer's name and city in the orders table, which depend on the customer's email, not on the order.
- Fix: a `customers` table that each order points at. Rahat Superstore had two cities; the one on its newest order, Hyderabad, was kept.
- `categories` wasn't needed for 3NF. It has its own table so a category can be renamed in one place and never be spelled two ways.

**The copy on purpose:** `order_items.unit_price` looks like `products.price`, but it is a different fact: what was charged that day. Basmati rice costs 2,300 now, and the eight older sales still say 2,150.

**The company in every key:** every primary and foreign key starts with `org_id`, so a row can't point at another company's row. Postgres refuses it.

**Nothing was lost:** 128 orders, 310 lines and 1,991,910 rupees of revenue, the same as counted while the sample data was made.

```mermaid
erDiagram
    customers ||--o{ orders : "places"
    orders ||--o{ order_items : "contains"
    products ||--o{ order_items : "is sold in"
    categories ||--o{ products : "groups"

    customers {
        text org_id PK
        integer customer_id PK
        text name
        text email "unique in a company"
        text city
    }
    categories {
        text org_id PK
        integer category_id PK
        text name "unique in a company"
    }
    products {
        text org_id PK, FK
        integer product_id PK
        integer category_id FK
        text name "unique in a company"
        numeric price "the price now"
    }
    orders {
        text org_id PK, FK
        integer order_id PK
        integer customer_id FK
        date order_date
    }
    order_items {
        text org_id PK, FK
        integer order_id PK, FK
        integer product_id PK, FK
        integer quantity
        numeric unit_price "the price when sold"
    }
```

## Practice

Practice:

## Reflection

- What I learned: database concepts, how a database integrates with Neon, and related topics.
- What was hard, and how I got past it: I found things simple in this step.
- What I will learn next on my own: multi-tenant databases.
