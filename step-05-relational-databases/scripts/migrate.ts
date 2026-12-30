// Applies the numbered SQL files in db/migrations/ to the database in MIGRATION_DATABASE_URL,
// in name order, once each. Run with: npm run db:migrate
//
// This script uses the OWNER connection string. The Worker never uses it.
// It never prints the connection string.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import pkg from "pg";

const { Client } = pkg;

const MIGRATIONS_DIR = join(import.meta.dirname, "..", "db", "migrations");
const FILE_PATTERN = /^(\d{4}_[a-z0-9_]+)\.sql$/;

// Branches this step may migrate: the dev branch, and the throwaway verification branch from step-05.
// The production and step-05 branches are never migrated by this script, even if this list changes.
const ALLOWED_BRANCHES = ["dev", "step-05-verify"];
const FORBIDDEN_BRANCHES = ["production", "step-05"];

function fail(message: string): never {
	console.error(`migrate: ${message}`);
	process.exit(1);
}

function checksumOf(sql: string): string {
	return createHash("sha256").update(sql, "utf8").digest("hex");
}

// Returns the migration files in name order. The version is the file name without ".sql".
async function listMigrations(): Promise<{ version: string; file: string }[]> {
	const names = await readdir(MIGRATIONS_DIR);
	const migrations: { version: string; file: string }[] = [];
	for (const file of names.sort()) {
		const match = FILE_PATTERN.exec(file);
		if (match) migrations.push({ version: match[1], file });
	}
	return migrations;
}

async function main(): Promise<void> {
	const url = process.env.MIGRATION_DATABASE_URL;
	if (!url) fail("MIGRATION_DATABASE_URL is not set. Copy .env.migrate.example to .env.migrate and fill it in.");

	// A guard against running against the wrong branch. It is a safety check, not a security boundary.
	const branch = process.env.MIGRATION_BRANCH ?? "";
	if (FORBIDDEN_BRANCHES.includes(branch)) {
		fail(`refusing to run: MIGRATION_BRANCH "${branch}" is never migrated by this script.`);
	}
	if (!ALLOWED_BRANCHES.includes(branch)) {
		fail(`refusing to run: MIGRATION_BRANCH must be one of ${ALLOWED_BRANCHES.join(", ")}.`);
	}

	// An empty folder is allowed. The tracking table is still created, so the first run always leaves a record.
	const migrations = await listMigrations();
	if (migrations.length === 0) console.log("no migration files yet in db/migrations/");

	const client = new Client({ connectionString: url });
	client.on("error", (error) => console.error(`migrate: connection error: ${error.message}`));
	await client.connect();

	try {
		// Creates the tracking table on the first run. IF NOT EXISTS makes later runs a no-op.
		await client.query(`
			CREATE TABLE IF NOT EXISTS schema_migrations (
				version    text PRIMARY KEY,
				checksum   text NOT NULL,
				applied_at timestamptz NOT NULL DEFAULT now()
			)
		`);

		const { rows } = await client.query<{ version: string; checksum: string }>(
			"SELECT version, checksum FROM schema_migrations"
		);
		const applied = new Map(rows.map((row) => [row.version, row.checksum]));
		const known = new Set(migrations.map((migration) => migration.version));

		// A recorded migration with no file means the history no longer matches this project.
		for (const version of applied.keys()) {
			if (!known.has(version)) fail(`recorded migration ${version} has no file in db/migrations/.`);
		}

		for (const { version, file } of migrations) {
			const sql = await readFile(join(MIGRATIONS_DIR, file), "utf8");
			const checksum = checksumOf(sql);
			const recorded = applied.get(version);

			if (recorded !== undefined) {
				if (recorded !== checksum) {
					fail(`${file} changed after it was applied. Leave applied files alone and write a new migration.`);
				}
				console.log(`skip   ${file} (already applied)`);
				continue;
			}

			// Each file runs and is recorded in one transaction, so a failure leaves no partial change.
			await client.query("BEGIN");
			try {
				await client.query(sql);
				await client.query("INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)", [version, checksum]);
				await client.query("COMMIT");
				console.log(`apply  ${file}`);
			} catch (error) {
				await client.query("ROLLBACK");
				fail(`${file} failed and was rolled back: ${error instanceof Error ? error.message : String(error)}`);
			}
		}
	} finally {
		await client.end();
	}
}

main().catch((error: unknown) => {
	fail(error instanceof Error ? error.message : String(error));
});
