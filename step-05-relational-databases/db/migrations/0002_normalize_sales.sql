-- 0002: normalize staging.flat_sales into 3NF tables. The steps are explained in NOTES.md.
-- Every table is owned by a company (org_id). Every primary key and foreign key includes org_id,
-- so no row can point at another company's row, even if an id is wrong.
-- The staging table is not modified or dropped, so it can still be queried next to the normalized tables.

-- ---------------------------------------------------------------------------
-- Tables, in dependency order: parents before children.
-- ---------------------------------------------------------------------------

CREATE TABLE categories (
  org_id      text    NOT NULL,
  category_id integer NOT NULL,
  name        text    NOT NULL CHECK (length(trim(name)) > 0),
  PRIMARY KEY (org_id, category_id),
  UNIQUE (org_id, name)
);

CREATE TABLE customers (
  org_id      text    NOT NULL,
  customer_id integer NOT NULL,
  name        text    NOT NULL CHECK (length(trim(name)) > 0),
  email       text    NOT NULL CHECK (position('@' IN email) > 1),
  city        text    NOT NULL CHECK (length(trim(city)) > 0),
  PRIMARY KEY (org_id, customer_id),
  UNIQUE (org_id, email)
);

CREATE TABLE products (
  org_id      text           NOT NULL,
  product_id  integer        NOT NULL,
  name        text           NOT NULL CHECK (length(trim(name)) > 0),
  category_id integer        NOT NULL,
  price       numeric(10, 2) NOT NULL CHECK (price >= 0),
  PRIMARY KEY (org_id, product_id),
  UNIQUE (org_id, name),
  FOREIGN KEY (org_id, category_id) REFERENCES categories (org_id, category_id)
);

CREATE TABLE orders (
  org_id      text    NOT NULL,
  order_id    text    NOT NULL CHECK (order_id ~ '^SO-[0-9]{4}$'),
  customer_id integer NOT NULL,
  order_date  date    NOT NULL,
  PRIMARY KEY (org_id, order_id),
  FOREIGN KEY (org_id, customer_id) REFERENCES customers (org_id, customer_id)
);

CREATE TABLE order_items (
  org_id     text           NOT NULL,
  order_id   text           NOT NULL,
  product_id integer        NOT NULL,
  quantity   integer        NOT NULL CHECK (quantity > 0),
  -- A deliberate copy: the price at the time of sale. Changing products.price later must not change past sales.
  unit_price numeric(10, 2) NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (org_id, order_id, product_id),
  FOREIGN KEY (org_id, order_id) REFERENCES orders (org_id, order_id),
  FOREIGN KEY (org_id, product_id) REFERENCES products (org_id, product_id)
);

-- ---------------------------------------------------------------------------
-- Temporary views used only while this migration runs. They are dropped at the end.
-- ---------------------------------------------------------------------------

-- Step 1 (first normal form): one row per product. A cell "A + B" becomes two rows.
-- WITH ORDINALITY numbers the products in each cell, so pos = 1 is the first product listed.
CREATE TEMP VIEW lines_1nf AS
SELECT
  f.org_id,
  f.order_id,
  f.order_date,
  f.customer_email,
  f.customer_name,
  f.customer_city,
  f.category,
  f.unit_price,
  f.quantity,
  p.product_name,
  p.pos
FROM staging.flat_sales AS f
CROSS JOIN LATERAL unnest(string_to_array(f.product_name, ' + '))
  WITH ORDINALITY AS p(product_name, pos);

-- The product catalog: built only from rows with a single product, so every price is unambiguous.
CREATE TEMP VIEW catalog_rows AS
SELECT DISTINCT org_id, product_name, category, unit_price
FROM staging.flat_sales
WHERE product_name NOT LIKE '% + %';

-- ---------------------------------------------------------------------------
-- Load the tables from the staging data.
-- ---------------------------------------------------------------------------

-- Categories: each distinct category, numbered per company.
INSERT INTO categories (org_id, category_id, name)
SELECT org_id,
       row_number() OVER (PARTITION BY org_id ORDER BY category),
       category
FROM (SELECT DISTINCT org_id, category FROM catalog_rows) AS c;

-- Products: from the catalog, with the category id looked up from categories.
INSERT INTO products (org_id, product_id, name, category_id, price)
SELECT cat.org_id,
       row_number() OVER (PARTITION BY cat.org_id ORDER BY cat.product_name),
       cat.product_name,
       c.category_id,
       cat.unit_price
FROM catalog_rows AS cat
JOIN categories AS c ON c.org_id = cat.org_id AND c.name = cat.category;

-- Customers (third normal form): the customer's details are stored once, keyed by email.
-- If one email had two different cities, this insert would fail on UNIQUE (org_id, email).
INSERT INTO customers (org_id, customer_id, name, email, city)
SELECT org_id,
       row_number() OVER (PARTITION BY org_id ORDER BY customer_email),
       customer_name,
       customer_email,
       customer_city
FROM (SELECT DISTINCT org_id, customer_name, customer_email, customer_city
      FROM staging.flat_sales) AS c;

-- Orders (second normal form): order-level facts only. The customer is a foreign key, not repeated details.
-- If one order had two dates, this insert would fail on the primary key.
INSERT INTO orders (org_id, order_id, customer_id, order_date)
SELECT o.org_id, o.order_id, cu.customer_id, o.order_date
FROM (SELECT DISTINCT org_id, order_id, customer_email, order_date
      FROM staging.flat_sales) AS o
JOIN customers AS cu ON cu.org_id = o.org_id AND cu.email = o.customer_email;

-- Order items (second normal form): one row per product per order.
-- The first product in a cell keeps the price on its line. Any other product takes the catalog price.
-- The line's quantity applies to every product in its cell. The spreadsheet does not say otherwise.
INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
SELECT l.org_id,
       l.order_id,
       pr.product_id,
       l.quantity,
       CASE WHEN l.pos = 1 THEN l.unit_price ELSE pr.price END
FROM lines_1nf AS l
JOIN products AS pr ON pr.org_id = l.org_id AND pr.name = l.product_name;

-- ---------------------------------------------------------------------------
-- Assertion: no row may be lost in the joins above. Any mismatch aborts the whole migration,
-- and the transaction rolls back. Counts are checked for the demo company only.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  bad text := '';
BEGIN
  IF (SELECT count(*) FROM categories WHERE org_id = 'demo-company') <> 4 THEN
    bad := bad || ' categories';
  END IF;
  IF (SELECT count(*) FROM products WHERE org_id = 'demo-company') <> 10 THEN
    bad := bad || ' products';
  END IF;
  IF (SELECT count(*) FROM customers WHERE org_id = 'demo-company') <> 12 THEN
    bad := bad || ' customers';
  END IF;
  IF (SELECT count(*) FROM orders WHERE org_id = 'demo-company') <> 120 THEN
    bad := bad || ' orders';
  END IF;
  IF (SELECT count(*) FROM order_items WHERE org_id = 'demo-company') <> 248 THEN
    bad := bad || ' order_items';
  END IF;
  IF bad <> '' THEN
    RAISE EXCEPTION 'Row count mismatch for demo-company after normalization:%', bad;
  END IF;
END $$;

DROP VIEW lines_1nf;
DROP VIEW catalog_rows;
