// Copies the demo company's sales (org_id = 'demo-company') into your own company,
// so your signed-in account can see them.
//
// Usage (from the step-05-relational-databases folder):
//   node --env-file=.env.verify scripts/seed-demo.ts <your-company-id>
//   node --env-file=.env.verify scripts/seed-demo.ts <your-company-id> --staging
//
// Default mode copies the five normalized tables.
// --staging copies the 240 flat rows of staging.flat_sales. It is allowed only on step-05-verify.
// This runs with the owner connection from the env file, like the migrations do.
// Each mode copies in one transaction: either everything is copied or nothing is.

import pkg from "pg";

const { Client } = pkg;

const DEMO_ORG = "demo-company";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const args = process.argv.slice(2);
const stagingMode = args.includes("--staging");
const targetOrgId = args.find((arg) => !arg.startsWith("--"))?.trim() ?? "";
if (targetOrgId.length === 0) {
  fail("Usage: node --env-file=.env.verify scripts/seed-demo.ts <your-company-id> [--staging]");
}
if (targetOrgId === DEMO_ORG) {
  fail("Refusing to copy the demo company into itself. Pass your own company ID.");
}
if (targetOrgId.length > 100) {
  fail("The company ID is too long.");
}

// Branch label -> the one Neon endpoint that branch must use. Endpoint IDs are infrastructure IDs, not secrets.
// production and step-05 are deliberately absent, so the seed can never target them.
const BRANCH_ENDPOINTS: Record<string, string> = {
  "step-05-verify": "ep-dawn-mountain-bo52z0p0",
  "dev": "ep-noisy-poetry-bonq2r02",
};

// Label check only. The endpoint check below is the real identity check.
const seedBranch = process.env.MIGRATION_BRANCH ?? "";
if (seedBranch === "production" || seedBranch === "step-05") {
  fail(`Refusing to seed: "${seedBranch}" is never seeded by this script.`);
}
if (!Object.prototype.hasOwnProperty.call(BRANCH_ENDPOINTS, seedBranch)) {
  fail(`MIGRATION_BRANCH must be one of: ${Object.keys(BRANCH_ENDPOINTS).join(", ")}.`);
}
if (stagingMode && seedBranch !== "step-05-verify") {
  fail("--staging is allowed only on the step-05-verify branch. Nothing was copied.");
}

const databaseUrl = process.env.MIGRATION_DATABASE_URL;
if (!databaseUrl) {
  fail("MIGRATION_DATABASE_URL is not set. Check the env file you pass with --env-file.");
}

// Real identity check: the connection host must belong to the Neon endpoint of the branch we claim.
// Only the hostname is read. The URL, password and user are never printed.
let connectedHost: string;
try {
  connectedHost = new URL(databaseUrl).hostname;
} catch {
  fail("MIGRATION_DATABASE_URL could not be parsed.");
}
const connectedEndpoint = connectedHost.split(".")[0].replace(/-pooler$/, "");
const expectedEndpoint = BRANCH_ENDPOINTS[seedBranch];
const endpointMatches =
  connectedEndpoint === expectedEndpoint || connectedEndpoint.startsWith(`${expectedEndpoint}-`);
if (!endpointMatches) {
  fail(`The connection is not the "${seedBranch}" branch endpoint. Nothing was copied.`);
}

// Local confirmation of the target company. Set in the env file, never committed.
const expectedOrg = process.env.SEED_EXPECTED_ORG ?? "";
if (expectedOrg.length === 0) {
  fail("SEED_EXPECTED_ORG is not set. Add the confirmed company ID to the local env file.");
}
if (targetOrgId !== expectedOrg) {
  fail("The company ID you passed does not match SEED_EXPECTED_ORG. Nothing was copied.");
}

// Staging copy settings. sheet_row is an integer PRIMARY KEY shared by all companies (migration 0001).
const STAGING_SOURCE_ROWS = 240;
const INT4_MAX = 2147483647;

// New sheet_row values start above the table's current maximum. $1 is the target company, $2 the demo company.
// The source is read in a subquery, so the copy only reads demo rows and never changes them.
const stagingCopySql = `
  INSERT INTO staging.flat_sales
    (sheet_row, org_id, order_id, order_date, customer_name, customer_email,
     customer_city, product_name, category, unit_price, quantity)
  SELECT base.max_row + src.rn, $1, src.order_id, src.order_date, src.customer_name,
         src.customer_email, src.customer_city, src.product_name, src.category,
         src.unit_price, src.quantity
  FROM (
    SELECT row_number() OVER (ORDER BY sheet_row) AS rn, order_id, order_date,
           customer_name, customer_email, customer_city, product_name, category,
           unit_price, quantity
    FROM staging.flat_sales
    WHERE org_id = $2
  ) AS src
  CROSS JOIN (SELECT coalesce(max(sheet_row), 0) AS max_row FROM staging.flat_sales) AS base`;

const client = new Client({ connectionString: databaseUrl });
client.on("error", (error) => {
  console.error(`database connection error: ${error.message}`);
});

// Parent tables come before child tables, so every foreign key finds its row.
// $1 is your company, $2 is the demo company.
const steps: Array<{ table: string; sql: string }> = [
  {
    table: "categories",
    sql: "INSERT INTO categories (org_id, category_id, name) SELECT $1, category_id, name FROM categories WHERE org_id = $2",
  },
  {
    table: "customers",
    sql: "INSERT INTO customers (org_id, customer_id, name, email, city) SELECT $1, customer_id, name, email, city FROM customers WHERE org_id = $2",
  },
  {
    table: "products",
    sql: "INSERT INTO products (org_id, product_id, name, category_id, price) SELECT $1, product_id, name, category_id, price FROM products WHERE org_id = $2",
  },
  {
    table: "orders",
    sql: "INSERT INTO orders (org_id, order_id, customer_id, order_date) SELECT $1, order_id, customer_id, order_date FROM orders WHERE org_id = $2",
  },
  {
    table: "order_items",
    sql: "INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price) SELECT $1, order_id, product_id, quantity, unit_price FROM order_items WHERE org_id = $2",
  },
];

async function copyStaging(): Promise<void> {
  // One lock for the whole staging table, taken by every staging copy whatever the company.
  // Two copies therefore cannot read the same max(sheet_row) and race for the same IDs.
  await client.query("SELECT pg_advisory_xact_lock(hashtext('staging.flat_sales'))");

  const target = await client.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM staging.flat_sales WHERE org_id = $1",
    [targetOrgId],
  );
  if ((target.rows[0]?.n ?? 0) > 0) {
    throw new Error("This company already has staging rows, so nothing was copied.");
  }

  const source = await client.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM staging.flat_sales WHERE org_id = $1",
    [DEMO_ORG],
  );
  if ((source.rows[0]?.n ?? 0) !== STAGING_SOURCE_ROWS) {
    throw new Error(`Expected ${STAGING_SOURCE_ROWS} demo staging rows, found ${source.rows[0]?.n ?? 0}. Nothing was copied.`);
  }

  const top = await client.query<{ top: number }>(
    "SELECT coalesce(max(sheet_row), 0)::int AS top FROM staging.flat_sales",
  );
  if ((top.rows[0]?.top ?? 0) + STAGING_SOURCE_ROWS > INT4_MAX) {
    throw new Error("sheet_row would exceed the integer range. Nothing was copied.");
  }

  const result = await client.query(stagingCopySql, [targetOrgId, DEMO_ORG]);
  if (result.rowCount !== STAGING_SOURCE_ROWS) {
    throw new Error(`Copied ${result.rowCount ?? 0} staging rows, expected ${STAGING_SOURCE_ROWS}. Rolling back.`);
  }
  console.log(`staging.flat_sales: copied ${result.rowCount} rows`);
}

async function main(): Promise<void> {
  await client.connect();
  try {
    await client.query("BEGIN");
    // Lock this company for the length of the transaction, so two seeds into the same company cannot run at once.
    // The lock is released automatically at COMMIT or ROLLBACK.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [targetOrgId]);

    // Staging mode returns before the normalized checks, which would refuse a company that already has normalized data.
    if (stagingMode) {
      await copyStaging();
      await client.query("COMMIT");
      console.log("Done. Your company now has the 240 flat staging rows.");
      return;
    }

    const demo = await client.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM orders WHERE org_id = $1",
      [DEMO_ORG],
    );
    if ((demo.rows[0]?.n ?? 0) === 0) {
      throw new Error("No demo data found. Run migrations 0001 and 0002 on the dev branch first.");
    }

    // Refuse to mix data: if your company already has rows, copy nothing.
    const existing = await client.query<{ n: number }>(
      `SELECT (
         (SELECT count(*) FROM categories WHERE org_id = $1) +
         (SELECT count(*) FROM customers WHERE org_id = $1) +
         (SELECT count(*) FROM products WHERE org_id = $1) +
         (SELECT count(*) FROM orders WHERE org_id = $1) +
         (SELECT count(*) FROM order_items WHERE org_id = $1)
       )::int AS n`,
      [targetOrgId],
    );
    if ((existing.rows[0]?.n ?? 0) > 0) {
      throw new Error("This company already has sales data, so nothing was copied.");
    }

    for (const step of steps) {
      const result = await client.query(step.sql, [targetOrgId, DEMO_ORG]);
      console.log(`${step.table}: copied ${result.rowCount ?? 0} rows`);
    }

    await client.query("COMMIT");
    console.log("Done. Your company now has the demo sales data.");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  fail(`Seed failed and was rolled back: ${message}`);
});
