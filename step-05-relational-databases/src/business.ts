import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { type DatabaseEnv, type PgClient, withTenantTransaction } from "./db";

// The ten business questions. The model can only pick one of these names.
export const QUESTION_NAMES = [
  "monthly_revenue",
  "units_by_month",
  "top_products",
  "top_customers",
  "revenue_by_category",
  "average_order_value",
  "orders_per_customer",
  "customers_by_city",
  "products_never_sold",
  "sales_by_weekday",
] as const;

export type QuestionName = (typeof QUESTION_NAMES)[number];

type Question = {
  description: string;
  // Ranking questions take a row limit as $2. Others take only the company ID as $1.
  takesLimit: boolean;
  // The question against the normalized tables.
  normalized: string;
  // The same question against staging.flat_sales. Null when the flat sheet cannot answer it.
  staging: string | null;
};

// Every query is fixed text. $1 is always the company ID. $2 is the row limit, only where takesLimit is true.
// Nothing from the model is ever placed into SQL text.
const QUESTIONS: Record<QuestionName, Question> = {
  monthly_revenue: {
    description: "Revenue for each calendar month, as YYYY-MM.",
    takesLimit: false,
    normalized: `SELECT to_char(o.order_date, 'YYYY-MM') AS month, sum(oi.quantity * oi.unit_price)::text AS revenue
      FROM orders o
      JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
      WHERE o.org_id = $1
      GROUP BY 1 ORDER BY 1`,
    staging: `SELECT to_char(order_date, 'YYYY-MM') AS month, sum(quantity * unit_price)::text AS revenue
      FROM staging.flat_sales
      WHERE org_id = $1
      GROUP BY 1 ORDER BY 1`,
  },
  units_by_month: {
    description: "Units sold for each calendar month, as YYYY-MM.",
    takesLimit: false,
    normalized: `SELECT to_char(o.order_date, 'YYYY-MM') AS month, sum(oi.quantity)::int AS units
      FROM orders o
      JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
      WHERE o.org_id = $1
      GROUP BY 1 ORDER BY 1`,
    staging: `SELECT to_char(order_date, 'YYYY-MM') AS month, sum(quantity)::int AS units
      FROM staging.flat_sales
      WHERE org_id = $1
      GROUP BY 1 ORDER BY 1`,
  },
  top_products: {
    description: "Products ranked by revenue, with units sold.",
    takesLimit: true,
    normalized: `SELECT p.name AS product, sum(oi.quantity)::int AS units, sum(oi.quantity * oi.unit_price)::text AS revenue
      FROM order_items oi
      JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
      WHERE oi.org_id = $1
      GROUP BY p.product_id, p.name
      ORDER BY sum(oi.quantity * oi.unit_price) DESC, p.name
      LIMIT $2`,
    staging: `SELECT product_name AS product, sum(quantity)::int AS units, sum(quantity * unit_price)::text AS revenue
      FROM staging.flat_sales
      WHERE org_id = $1
      GROUP BY product_name
      ORDER BY sum(quantity * unit_price) DESC, product_name
      LIMIT $2`,
  },
  top_customers: {
    description: "Customers ranked by total spend.",
    takesLimit: true,
    normalized: `SELECT cu.name AS customer, sum(oi.quantity * oi.unit_price)::text AS revenue
      FROM orders o
      JOIN customers cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
      JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
      WHERE o.org_id = $1
      GROUP BY cu.customer_id, cu.name
      ORDER BY sum(oi.quantity * oi.unit_price) DESC, cu.name
      LIMIT $2`,
    staging: `SELECT customer_name AS customer, sum(quantity * unit_price)::text AS revenue
      FROM staging.flat_sales
      WHERE org_id = $1
      GROUP BY customer_email, customer_name
      ORDER BY sum(quantity * unit_price) DESC, customer_name
      LIMIT $2`,
  },
  revenue_by_category: {
    description: "Revenue for each product category.",
    takesLimit: false,
    normalized: `SELECT c.name AS category, sum(oi.quantity * oi.unit_price)::text AS revenue
      FROM order_items oi
      JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
      JOIN categories c ON c.org_id = p.org_id AND c.category_id = p.category_id
      WHERE oi.org_id = $1
      GROUP BY c.category_id, c.name
      ORDER BY c.name`,
    staging: `SELECT category, sum(quantity * unit_price)::text AS revenue
      FROM staging.flat_sales
      WHERE org_id = $1
      GROUP BY category
      ORDER BY category`,
  },
  average_order_value: {
    description: "The average revenue per order, rounded to two decimals.",
    takesLimit: false,
    normalized: `SELECT round(sum(oi.quantity * oi.unit_price) / count(DISTINCT o.order_id), 2)::text AS average_order_value
      FROM orders o
      JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
      WHERE o.org_id = $1`,
    staging: `SELECT round(sum(quantity * unit_price) / count(DISTINCT order_id), 2)::text AS average_order_value
      FROM staging.flat_sales
      WHERE org_id = $1`,
  },
  orders_per_customer: {
    description: "Customers ranked by how many orders they placed.",
    takesLimit: true,
    normalized: `SELECT cu.name AS customer, count(*)::int AS order_count
      FROM orders o
      JOIN customers cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
      WHERE o.org_id = $1
      GROUP BY cu.customer_id, cu.name
      ORDER BY order_count DESC, cu.name
      LIMIT $2`,
    staging: `SELECT customer_name AS customer, count(DISTINCT order_id)::int AS order_count
      FROM staging.flat_sales
      WHERE org_id = $1
      GROUP BY customer_email, customer_name
      ORDER BY order_count DESC, customer_name
      LIMIT $2`,
  },
  customers_by_city: {
    description: "How many customers live in each city.",
    takesLimit: false,
    normalized: `SELECT city, count(*)::int AS customer_count
      FROM customers
      WHERE org_id = $1
      GROUP BY city
      ORDER BY customer_count DESC, city`,
    staging: `SELECT customer_city AS city, count(DISTINCT customer_email)::int AS customer_count
      FROM staging.flat_sales
      WHERE org_id = $1
      GROUP BY customer_city
      ORDER BY customer_count DESC, customer_city`,
  },
  products_never_sold: {
    description: "Products in the catalog that never appear on an order.",
    takesLimit: false,
    normalized: `SELECT p.name AS product
      FROM products p
      WHERE p.org_id = $1
        AND NOT EXISTS (
          SELECT 1 FROM order_items oi
          WHERE oi.org_id = p.org_id AND oi.product_id = p.product_id
        )
      ORDER BY p.name`,
    // The flat sheet has no product catalog, so it cannot answer this question.
    staging: null,
  },
  sales_by_weekday: {
    description: "Revenue for each day of the week, Monday first.",
    takesLimit: false,
    normalized: `SELECT to_char(o.order_date, 'Dy') AS weekday, sum(oi.quantity * oi.unit_price)::text AS revenue
      FROM orders o
      JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
      WHERE o.org_id = $1
      GROUP BY to_char(o.order_date, 'Dy'), extract(isodow FROM o.order_date)
      ORDER BY extract(isodow FROM o.order_date)`,
    staging: `SELECT to_char(order_date, 'Dy') AS weekday, sum(quantity * unit_price)::text AS revenue
      FROM staging.flat_sales
      WHERE org_id = $1
      GROUP BY to_char(order_date, 'Dy'), extract(isodow FROM order_date)
      ORDER BY extract(isodow FROM order_date)`,
  },
};

// The fixed tables that describe_schema reports. Only structure is read, never sales rows.
const SCHEMA_TABLES = ["categories", "customers", "products", "orders", "order_items", "flat_sales"];

async function runQuestion(
  client: PgClient,
  companyId: string,
  sql: string,
  takesLimit: boolean,
  limit: number
): Promise<Record<string, unknown>[]> {
  const params = takesLimit ? [companyId, limit] : [companyId];
  const result = await client.query(sql, params);
  return result.rows;
}

async function describeSchema(env: DatabaseEnv, companyId: string) {
  return withTenantTransaction(
    env,
    companyId,
    async (client) => {
      const columns = await client.query(
        `SELECT table_schema, table_name, column_name, data_type, is_nullable
         FROM information_schema.columns
         WHERE table_schema IN ('public', 'staging') AND table_name = ANY($1)
         ORDER BY table_schema, table_name, ordinal_position`,
        [SCHEMA_TABLES]
      );
      const constraints = await client.query(
        `SELECT conrelid::regclass::text AS table_name, conname AS constraint_name, pg_get_constraintdef(oid) AS definition
         FROM pg_constraint
         WHERE connamespace = 'public'::regnamespace AND conrelid::regclass::text = ANY($1)
         ORDER BY table_name, constraint_name`,
        [SCHEMA_TABLES]
      );
      return { columns: columns.rows, constraints: constraints.rows };
    },
    { readOnly: true }
  );
}

async function answerQuestion(env: DatabaseEnv, companyId: string, name: QuestionName, limit: number) {
  const question = QUESTIONS[name];
  const rows = await withTenantTransaction(
    env,
    companyId,
    (client) => runQuestion(client, companyId, question.normalized, question.takesLimit, limit),
    { readOnly: true }
  );
  return { question: name, description: question.description, rows };
}

async function compareDesigns(env: DatabaseEnv, companyId: string, name: QuestionName, limit: number) {
  const question = QUESTIONS[name];

  return withTenantTransaction(
    env,
    companyId,
    async (client) => {
      const normalizedRows = await runQuestion(client, companyId, question.normalized, question.takesLimit, limit);

      const messy = await client.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM staging.flat_sales WHERE org_id = $1 AND product_name LIKE '% + %'",
        [companyId]
      );
      const messyCellRows = messy.rows[0]?.n ?? 0;

      const differences: string[] = [];
      if (messyCellRows > 0) {
        differences.push(
          `${messyCellRows} staging rows hold two products in one cell. The flat design gives only the first product's price and attaches the quantity to the combined name.`
        );
      }

      if (question.staging === null) {
        differences.push("The flat sheet cannot answer this question, because it has no product catalog.");
        return { question: name, comparable: false, normalizedRows, stagingRows: null, differences };
      }

      const stagingRows = await runQuestion(client, companyId, question.staging, question.takesLimit, limit);
      // The flat sheet has no rows for this organization, so there is nothing to compare against.
      // Report that plainly instead of claiming the two designs disagree.
      if (stagingRows.length === 0 && normalizedRows.length > 0) {
        differences.push(
          "Staging data is missing for this organization: staging.flat_sales has no rows for your company, so the flat sheet cannot be compared with the normalized tables yet."
        );
        return { question: name, comparable: false, normalizedRows, stagingRows, differences };
      }

      const agree = JSON.stringify(normalizedRows) === JSON.stringify(stagingRows);
      if (!agree) {
        differences.push("The flat sheet and the normalized tables return different results for this question.");
      }

      return { question: name, comparable: true, agree, normalizedRows, stagingRows, differences };
    },
    { readOnly: true }
  );
}

function asText(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

// Registers the three read-only business tools. Each one reads the company from the verified request context.
export function registerBusinessTools(
  server: McpServer,
  env: DatabaseEnv,
  getContext: () => { companyId: string }
): void {
  const questionInput = {
    question: z.enum(QUESTION_NAMES).describe("Which fixed business question to answer."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(20)
      .default(10)
      .describe("Maximum rows for ranking questions. Other questions ignore it."),
  };

  server.registerTool(
    "describe_schema",
    {
      description:
        "List the tables, columns, data types and key constraints of the business database, for the public and staging schemas. Use it before answering a question about the data's structure, or when the user asks which fields exist. It returns structure only, never sales rows. Read-only.",
      annotations: { readOnlyHint: true },
    },
    async () => {
      const { companyId } = getContext();
      try {
        const schema = await describeSchema(env, companyId);
        return {
          content: [{ type: "text", text: asText(schema) }],
          structuredContent: schema,
        };
      } catch (error) {
        console.error("describe_schema failed:", error instanceof Error ? error.message : String(error));
        return {
          isError: true,
          content: [{ type: "text", text: "The business database could not be read. Try again later." }],
        };
      }
    }
  );

  server.registerTool(
    "answer_business_question",
    {
      description:
        "Answer one of ten fixed questions about your company's sales: monthly_revenue, units_by_month, top_products, top_customers, revenue_by_category, average_order_value, orders_per_customer, customers_by_city, products_never_sold, sales_by_weekday. Use it whenever the user asks a question these names cover. Choose the question name and an optional limit. You cannot write SQL. Read-only, and it covers only the signed-in user's company.",
      inputSchema: questionInput,
      annotations: { readOnlyHint: true },
    },
    async ({ question, limit }) => {
      const { companyId } = getContext();
      try {
        const answer = await answerQuestion(env, companyId, question, limit);
        return {
          content: [{ type: "text", text: asText(answer) }],
          structuredContent: answer,
        };
      } catch (error) {
        console.error("answer_business_question failed:", error instanceof Error ? error.message : String(error));
        return {
          isError: true,
          content: [{ type: "text", text: "The question could not be answered right now. Try again later." }],
        };
      }
    }
  );

  server.registerTool(
    "compare_designs",
    {
      description:
        "Run one of the ten business questions against the flat staging sheet and against the normalized tables, then report whether they agree and which anomalies the flat design causes, such as two products in one cell. Use it when the user asks why numbers differ between the sheet and the database, or asks to check the normalization. Read-only, and it covers only the signed-in user's company.",
      inputSchema: questionInput,
      annotations: { readOnlyHint: true },
    },
    async ({ question, limit }) => {
      const { companyId } = getContext();
      try {
        const report = await compareDesigns(env, companyId, question, limit);
        return {
          content: [{ type: "text", text: asText(report) }],
          structuredContent: report,
        };
      } catch (error) {
        console.error("compare_designs failed:", error instanceof Error ? error.message : String(error));
        return {
          isError: true,
          content: [{ type: "text", text: "The designs could not be compared right now. Try again later." }],
        };
      }
    }
  );
}
