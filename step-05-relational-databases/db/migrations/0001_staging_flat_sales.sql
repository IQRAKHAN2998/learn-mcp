-- 0001: the staging table for the messy spreadsheet of a year's sales.
-- One row per order line. The customer and product are repeated on every line, as in a spreadsheet export.
-- This table is never normalized in place. Later migrations read from it to build the 3NF tables.

CREATE SCHEMA IF NOT EXISTS staging;

CREATE TABLE staging.flat_sales (
  sheet_row      integer PRIMARY KEY,
  org_id         text NOT NULL,
  order_id       text NOT NULL,
  order_date     date NOT NULL,
  customer_name  text NOT NULL,
  customer_email text NOT NULL,
  customer_city  text NOT NULL,
  product_name   text NOT NULL,
  category       text NOT NULL,
  unit_price     numeric(10, 2) NOT NULL,
  quantity       integer NOT NULL CHECK (quantity > 0)
);

INSERT INTO staging.flat_sales (
  sheet_row, org_id, order_id, order_date,
  customer_name, customer_email, customer_city,
  product_name, category, unit_price, quantity
)
WITH customers (id, name, email, city) AS (
  VALUES
    (1,  'Ayesha Khan',   'ayesha.khan@example.com',    'Karachi'),
    (2,  'Bilal Ahmed',   'bilal.ahmed@example.com',    'Lahore'),
    (3,  'Sana Malik',    'sana.malik@example.com',     'Islamabad'),
    (4,  'Hamza Qureshi', 'hamza.qureshi@example.com',  'Karachi'),
    (5,  'Fatima Noor',   'fatima.noor@example.com',    'Lahore'),
    (6,  'Omar Siddiqui', 'omar.siddiqui@example.com',  'Hyderabad'),
    (7,  'Zara Hussain',  'zara.hussain@example.com',   'Karachi'),
    (8,  'Ali Raza',      'ali.raza@example.com',       'Rawalpindi'),
    (9,  'Mariam Shah',   'mariam.shah@example.com',    'Lahore'),
    (10, 'Usman Tariq',   'usman.tariq@example.com',    'Islamabad'),
    (11, 'Hira Javed',    'hira.javed@example.com',     'Multan'),
    (12, 'Danyal Mir',    'danyal.mir@example.com',     'Karachi')
),
products (id, name, category, price) AS (
  VALUES
    (1,  'Ceramic Mug',      'Kitchen', 8.50),
    (2,  'Olive Oil 500ml',  'Pantry',  6.25),
    (3,  'Desk Lamp',        'Office',  24.90),
    (4,  'Notebook A5',      'Office',  3.40),
    (5,  'Bath Towel',       'Home',    12.00),
    (6,  'Pour-over Kettle', 'Kitchen', 39.00),
    (7,  'Green Tea 100g',   'Pantry',  5.75),
    (8,  'Desk Organiser',   'Office',  14.50),
    (9,  'Cotton Throw',     'Home',    29.00),
    (10, 'Chef Knife',       'Kitchen', 48.00)
),
-- 240 lines make 120 orders, two lines per order. Every choice is a fixed formula,
-- so the data is the same on every run and the migration is reproducible.
lines AS (
  SELECT
    s                                   AS sheet_row,
    (s + 1) / 2                         AS order_no,
    ((((s + 1) / 2) * 5) % 12) + 1      AS customer_id,
    ((s * 7) % 10) + 1                  AS product_id,
    1 + (s % 3)                         AS quantity
  FROM generate_series(1, 240) AS s
)
SELECT
  l.sheet_row,
  'demo-company',
  'SO-' || lpad(l.order_no::text, 4, '0'),
  -- Order 1 falls on 2026-01-01 (offset 0) and order 120 on 2026-12-31 (offset 364).
  -- The 120 orders are spread evenly across the year, in order-number sequence.
  date '2026-01-01' + (((l.order_no - 1) * 364) / 119),
  c.name,
  c.email,
  c.city,
  -- Every 15th order has a messy cell: the first line lists two products.
  CASE WHEN l.order_no % 15 = 0 AND l.sheet_row % 2 = 1
       THEN p.name || ' + ' || p2.name
       ELSE p.name
  END,
  p.category,
  p.price,
  l.quantity
FROM lines AS l
JOIN customers AS c  ON c.id  = l.customer_id
JOIN products  AS p  ON p.id  = l.product_id
JOIN products  AS p2 ON p2.id = ((l.sheet_row * 7 + 3) % 10) + 1;
