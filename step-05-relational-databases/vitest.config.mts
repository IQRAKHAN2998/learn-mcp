import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
	plugins: [
		cloudflareTest({
			wrangler: { configPath: "./wrangler.jsonc" },
			// Test-only values. They are not secrets and are never used in production.
			// They match the host the tests call (https://example.com), so cookies and the MCP resource line up.
			miniflare: {
				bindings: {
					BETTER_AUTH_URL: "https://example.com",
					BETTER_AUTH_SECRET: "test-only-secret-not-used-in-production-0000000000",
					MCP_RESOURCE: "https://example.com/mcp",
				},
			},
		}),
	],
});
