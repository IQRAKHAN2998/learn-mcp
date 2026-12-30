# Step 05 notes: from one flat sheet to normalized tables

## Live URL

`https://learn-mcp-step-05.iqrakhan2998.workers.dev/mcp`

## The starting point

`staging.flat_sales` is one row per product line of a sale. It holds 240 rows, 120 orders, and 12 customers. Every row repeats the customer and order details. Eight cells in `product_name` hold two products joined by ` + `.

Columns:

| Column | Meaning |
| --- | --- |
| `sheet_row` | row number in the sheet (primary key of the staging table) |
| `org_id` | the company that owns the row |
| `order_id` | the order, `SO-0001` to `SO-0120` |
| `order_date` | date of the order |
| `customer_name`, `customer_email`, `customer_city` | the customer |
| `product_name` | the product, or two products joined by ` + ` |
| `category` | the product's category |
| `unit_price` | price of the first product on the line |
| `quantity` | units on the line |

## Step 1: first normal form (1NF)

**Rule:** every cell holds one atomic value, and each row is one fact.

**What breaks it:** `product_name` in sheet rows 29, 59, 89, 119, 149, 179, 209, and 239. For example, row 29 holds two products in one cell.

**Fix:** split each cell into one row per product with `unnest(string_to_array(product_name, ' + ')) WITH ORDINALITY`. The ordinal `pos` records which product was first in the cell. That position matters later for the price.

## Step 2: second normal form (2NF)

**Rule:** every non-key column depends on the whole primary key. With a composite key, no column may depend on only part of it.

The logical key of a product line is `(order_id, product_name)`: one product per order. The staging table's actual primary key is `sheet_row`, a row number from the sheet. The logical key is the one the normalization reasons about, because a sheet row number says nothing about the business. `sheet_row` is not carried into the new tables.

**What breaks it:**
- `order_date` and `customer_*` depend only on `order_id`. They are repeated on every line of an order.
- `category` and the catalog price depend only on `product_name`.

**Fix:**
- Order facts move to `orders`.
- Product facts move to `products`.
- What is left on a line, `quantity` and the price at sale, goes to `order_items`, keyed by `(org_id, order_id, product_id)`.

## Step 3: third normal form (3NF)

**Rule:** no non-key column depends on another non-key column. Such a dependency is transitive.

**What breaks it:**
- `customer_name` and `customer_city` depend on `customer_email`, which depends on `order_id`. The chain is `order_id -> customer_email -> customer_city`.
- `category` depends on `product`, which depends on the product's key. The chain is `product -> category`.

**Fix:**
- Customer facts move to `customers`, keyed by `(org_id, customer_id)` with `email` unique per company.
- Categories move to `categories`, and `products` refers to them with a foreign key.

## Keeping `unit_price` on purpose

`order_items.unit_price` is a copy of the price at sale time. It is not a foreign key to `products.price`.

Reason: prices change, but a past sale must not change with them. If the Desk Lamp goes from 24.90 to 29.00 next month, last year's invoices must still show 24.90. A join to the current price would silently rewrite history.

Right now the copy equals the catalog price on every row, so nothing looks different. The copy only matters once a price changes.

## Multi-company rule

Every table has `org_id` as the first column of its primary key. Every foreign key includes `org_id`, for example `FOREIGN KEY (org_id, customer_id) REFERENCES customers (org_id, customer_id)`. A row therefore cannot point at another company's row, even if an id is wrong. Row-level security is added in step 6.

## Messy-cell assumptions

For the eight two-product cells:
- The first product keeps the line's `unit_price` and `quantity`.
- The second product takes the line's `quantity`. Its price comes from the catalog, because the sheet gives only one price per line.

Both are assumptions. The sheet does not say them. They are written down here so the data can be checked.

## Final schema

| Table | Primary key | Foreign keys | Constraints |
| --- | --- | --- | --- |
| `categories` | `(org_id, category_id)` | none | name not blank, `UNIQUE (org_id, name)` |
| `customers` | `(org_id, customer_id)` | none | name and city not blank, email contains `@`, `UNIQUE (org_id, email)` |
| `products` | `(org_id, product_id)` | `(org_id, category_id)` to `categories` | price >= 0, `UNIQUE (org_id, name)` |
| `orders` | `(org_id, order_id)` | `(org_id, customer_id)` to `customers` | `order_id` matches `SO-` plus 4 digits |
| `order_items` | `(org_id, order_id, product_id)` | `(org_id, order_id)` to `orders`, `(org_id, product_id)` to `products` | quantity > 0, unit_price >= 0 |

Expected row counts after migration 0002 on the demo company: categories 4, products 10, customers 12, orders 120, order_items 248 (240 lines plus 8 extra products from the messy cells).

## Design choice: unique product names

`products` has `UNIQUE (org_id, name)`. This is deliberate. Within one company, a product name identifies one product, so two rows named "Desk Lamp" would make it unclear which product an order line means. The constraint stops duplicates inside a company. Different companies can each have a "Desk Lamp", because the constraint includes `org_id`. The trade-off: a company that wants two products with the same name, such as two sizes, must give them distinct names first.

## ER diagram

```mermaid
erDiagram
  CATEGORIES ||--o{ PRODUCTS : "groups"
  CUSTOMERS ||--o{ ORDERS : "places"
  ORDERS ||--|{ ORDER_ITEMS : "contains"
  PRODUCTS ||--o{ ORDER_ITEMS : "sold as"

  CATEGORIES {
    text org_id PK
    integer category_id PK
    text name
  }
  CUSTOMERS {
    text org_id PK
    integer customer_id PK
    text name
    text email
    text city
  }
  PRODUCTS {
    text org_id PK
    integer product_id PK
    text name
    integer category_id FK
    numeric price
  }
  ORDERS {
    text org_id PK
    text order_id PK
    integer customer_id FK
    date order_date
  }
  ORDER_ITEMS {
    text org_id PK
    text order_id PK
    integer product_id PK
    integer quantity
    numeric unit_price
  }
```

## Seeding your own company

The demo company's rows use `org_id = 'demo-company'`. The seed script copies them into your company so your signed-in account can see them:

```
node --env-file=.env.migrate scripts/seed-demo.ts <your-company-id>
```

Or, with the npm script: `npm run db:seed -- <your-company-id>`.

The seed refuses to copy the demo company into itself. It refuses when your company already has data. It runs in one transaction. It runs only when `MIGRATION_BRANCH` is `dev` or `step-05-verify`, and only when the connection's Neon endpoint matches that branch (`step-05-verify` is the branch the deployed Worker uses). It also requires `SEED_EXPECTED_ORG` in the local env file to equal the company ID you pass. Never put `production` or `step-05` here: the script refuses both. For the verify branch, use `.env.verify`. Keep `SEED_EXPECTED_ORG` local and never commit it. It uses the owner connection, like the migrations do, so it is not something the Worker runs.

Find your company ID in the organization your signed-in account belongs to. Do not put it in a file that gets committed.

### Staging copy for compare_designs

The normalized seed does not copy the flat sheet. `compare_designs` compares the flat sheet with the normalized tables. An organization that has normalized data but no staging rows gets `comparable: false`. To give your company the flat sheet too, run the staging mode once on the verify branch, using `.env.verify`:

```
node --env-file=.env.verify scripts/seed-demo.ts <your-company-id> --staging
```

What it does:

- Copies the 240 rows of `staging.flat_sales` from `demo-company` into your company. The demo rows are never changed or deleted.
- Gives each copied row a new `sheet_row`, above the largest `sheet_row` already in the table. `sheet_row` is the table's global primary key, so the new IDs cannot collide with existing rows and are checked against the integer range before the insert.
- Takes one advisory lock for the whole staging table, so two staging copies, even into different companies, cannot read the same maximum and race.
- Runs in one transaction. If the copied row count is not exactly 240, it rolls back.
- Uses the same branch, endpoint and `SEED_EXPECTED_ORG` checks as the normal seed. Only `step-05-verify` allows `--staging`.
- Refuses if your company already has staging rows.
- Does not touch the normalized tables and does not require them. The normalized seed is unchanged when `--staging` is absent.

Verify with this read-only query, replacing the placeholder as in section 5:

```sql
SELECT count(*) AS staging_rows, min(sheet_row) AS first_row, max(sheet_row) AS last_row
FROM staging.flat_sales WHERE org_id = 'REPLACE_WITH_YOUR_COMPANY_ID';
```

Expected: `staging_rows` 240, and `first_row` above the demo company's largest `sheet_row` (241 and 480 if the demo rows are 1 to 240).

## Run order on the dev branch

1. `npm run db:migrate` applies `0001_staging_flat_sales.sql`, then `0002_normalize_sales.sql`.
2. `npm run db:seed -- <your-company-id>` copies the demo data into your company.
3. Run the verification queries in the next section, in order.

## Verification queries

Run these on the dev branch after `npm run db:migrate` and `npm run db:seed`. They only read data. Query 5 counts your company instead of the demo company. Replace `REPLACE_WITH_YOUR_COMPANY_ID` in it with your company ID, as explained in section 5.

### 1. Row counts for the demo company

```sql
SELECT 'categories' AS table_name, count(*) AS rows FROM categories WHERE org_id = 'demo-company'
UNION ALL SELECT 'customers', count(*) FROM customers WHERE org_id = 'demo-company'
UNION ALL SELECT 'products', count(*) FROM products WHERE org_id = 'demo-company'
UNION ALL SELECT 'orders', count(*) FROM orders WHERE org_id = 'demo-company'
UNION ALL SELECT 'order_items', count(*) FROM order_items WHERE org_id = 'demo-company';
```

Expected: categories 4, customers 12, products 10, orders 120, order_items 248.

The staging source should still have 240 rows:

```sql
SELECT count(*) AS staging_rows FROM staging.flat_sales;
```

Expected: 240.

### 2. Date checks

```sql
SELECT min(order_date) AS first_date, max(order_date) AS last_date, count(*) AS orders
FROM orders WHERE org_id = 'demo-company';
```

Expected: first_date 2026-01-01, last_date 2026-12-31, orders 120.

Every order's date must match its staging rows. This returns 0:

```sql
SELECT count(*) AS mismatched_dates
FROM orders o
WHERE o.org_id = 'demo-company'
  AND o.order_date <> (SELECT min(f.order_date) FROM staging.flat_sales f WHERE f.order_id = o.order_id AND f.org_id = o.org_id);
```

Expected: 0.

### 3. Messy cells: orders with three lines

An order with a two-product cell has three lines. All other orders have two.

```sql
SELECT order_id, count(*) AS items
FROM order_items WHERE org_id = 'demo-company'
GROUP BY order_id HAVING count(*) > 2
ORDER BY order_id;
```

Expected: 8 rows, SO-0015, SO-0030, SO-0045, SO-0060, SO-0075, SO-0090, SO-0105, SO-0120, each with items 3.

### 4. One messy order, line by line

```sql
SELECT p.name AS product, oi.quantity, oi.unit_price
FROM order_items oi
JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
WHERE oi.org_id = 'demo-company' AND oi.order_id = 'SO-0015'
ORDER BY p.name;
```

Expected: Ceramic Mug 1 8.50; Green Tea 3 5.75; Notebook A5 3 3.40. Notebook A5 and Green Tea share the cell on sheet row 29, so both get quantity 3. Notebook A5 keeps the line's price, and Green Tea takes its catalog price.

### 5. Seed check for your company

After `npm run db:seed`, run this query. It counts the rows in your company, so the counts must match the demo company: categories 4, customers 12, products 10, orders 120, order_items 248.

```sql
-- Replace REPLACE_WITH_YOUR_COMPANY_ID with your company ID. Keep the single quotes.
SELECT 'categories' AS table_name, count(*) AS rows FROM categories WHERE org_id = 'REPLACE_WITH_YOUR_COMPANY_ID'
UNION ALL SELECT 'customers', count(*) FROM customers WHERE org_id = 'REPLACE_WITH_YOUR_COMPANY_ID'
UNION ALL SELECT 'products', count(*) FROM products WHERE org_id = 'REPLACE_WITH_YOUR_COMPANY_ID'
UNION ALL SELECT 'orders', count(*) FROM orders WHERE org_id = 'REPLACE_WITH_YOUR_COMPANY_ID'
UNION ALL SELECT 'order_items', count(*) FROM order_items WHERE org_id = 'REPLACE_WITH_YOUR_COMPANY_ID';
```

To fill it in, replace every `REPLACE_WITH_YOUR_COMPANY_ID` with the same company ID you passed to `npm run db:seed`. Keep the single quotes around it. Do not run the query while the placeholder is still in it: it would count zero rows and tell you nothing.

## Reflection

The biggest thing I learned is that repeated data in one flat sheet is where wrong numbers come from. Going through the normal forms one step at a time (1NF, 2NF, 3NF) made it clear why customer and product details move into their own tables. Keeping `unit_price` as a copy on each order line was a useful lesson too: a past sale should not change when the catalog price changes. While working on the staging seed and `compare_designs`, I saw that empty data and real mismatched data are different things, so the tool has to report them differently. Next time I would add the same kind of safety checks to any seed script before it touches real data.
