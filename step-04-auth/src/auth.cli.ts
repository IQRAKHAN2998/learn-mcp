import { betterAuth } from "better-auth";
import Database from "better-sqlite3";
import { buildAuthOptions } from "./auth";

// Used only by `npm run auth:schema` to generate the auth schema SQL.
// The CLI cannot reach D1, so it introspects a local SQLite file instead.
// The Worker never imports this file. Runtime auth uses D1 through src/auth.ts.
// The values below are placeholders: schema generation does not sign or verify anything.
function createSchemaAuth() {
	let instance: ReturnType<typeof betterAuth> | undefined;
	const getAuth = () => {
		if (!instance) throw new Error("Schema auth is not initialised yet.");
		return instance;
	};
	instance = betterAuth(
		buildAuthOptions(
			new Database(".wrangler/auth-schema.sqlite"),
			{
				BETTER_AUTH_URL: "http://localhost:8787",
				BETTER_AUTH_SECRET: "schema-generation-only-not-used-at-runtime",
				MCP_RESOURCE: "http://localhost:8787/mcp",
			},
			getAuth,
			async () => undefined
		)
	);
	return instance;
}

export const auth = createSchemaAuth();
