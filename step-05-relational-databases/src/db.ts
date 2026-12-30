import pkg from "pg";

const { Client } = pkg;

export type PgClient = InstanceType<typeof Client>;

export interface DatabaseEnv {
  DATABASE_URL: string;
}

export interface TenantTransactionOptions {
  // When true, the transaction is opened READ ONLY, so any write fails inside the database.
  readOnly?: boolean;
}

// Runs work inside one transaction, with the company set for the session.
// The company ID is passed as a parameter, never concatenated into SQL.
export async function withTenantTransaction<T>(
  env: DatabaseEnv,
  orgId: string,
  work: (client: PgClient) => Promise<T>,
  options: TenantTransactionOptions = {}
): Promise<T> {
  if (orgId.length === 0) {
    throw new Error("A company ID is required for database access.");
  }

  const client = new Client({ connectionString: env.DATABASE_URL });
  client.on("error", (error) => {
    console.error(`database connection error: ${error.message}`);
  });

  await client.connect();
  try {
    await client.query(options.readOnly ? "BEGIN READ ONLY" : "BEGIN");
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end().catch(() => {});
  }
}
