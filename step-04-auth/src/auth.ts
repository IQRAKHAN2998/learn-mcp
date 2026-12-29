import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { fetchCimdMetadataResource } from "./cimd-transport";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { jwt, organization } from "better-auth/plugins";

// Values the Worker reads from its bindings and secrets.
export interface AuthEnv {
	AUTH_DB: D1Database;
	BETTER_AUTH_URL: string;
	BETTER_AUTH_SECRET: string;
	// The canonical MCP resource URL, for example https://<host>/mcp.
	MCP_RESOURCE: string;
}

// The access token claim that carries the company (organization) the user chose.
// Namespaced, as RFC 9068 asks for non-standard claims.
export const COMPANY_CLAIM = "https://learn-mcp.example/claims/company_id";

// Returns the company a user belongs to. In this step every user has one personal company.
export type PersonalCompanyLookup = (userId: string) => Promise<string | undefined>;

// The organization plugin's createOrganization endpoint, as this file uses it.
type CreateOrganizationApi = {
	createOrganization: (context: { body: { name: string; slug: string; userId: string } }) => Promise<unknown>;
};

// CIMD metadata is fetched with the Worker's built-in fetch. The transport in
// ./cimd-transport enforces HTTPS only, no redirects, a 5-second timeout, a 5 KB
// body limit, and no credentials. Every failure rejects, so the plugin fails closed.

// Builds the Better Auth options. The database is passed in so the same
// options can run in the Worker (D1) and in the schema CLI (local SQLite).
export function buildAuthOptions(
	database: BetterAuthOptions["database"],
	env: Pick<AuthEnv, "BETTER_AUTH_URL" | "BETTER_AUTH_SECRET" | "MCP_RESOURCE">,
	getAuth: () => ReturnType<typeof betterAuth>,
	lookupPersonalCompany: PersonalCompanyLookup
): BetterAuthOptions {
	return {
		baseURL: env.BETTER_AUTH_URL,
		secret: env.BETTER_AUTH_SECRET,
		database,

		// Email and password sign-in. Email verification and password reset are not set up yet.
		emailAndPassword: {
			enabled: true,
		},

		// Turns off Better Auth's own /token path, so the OAuth provider's token endpoint is the only one.
		disabledPaths: ["/token"],

		databaseHooks: {
			user: {
				create: {
					// Every new user gets a personal company and becomes its admin.
					after: async (user) => {
						// buildAuthOptions returns plain BetterAuthOptions, so the organization plugin's
						// endpoints are not in the inferred type. This cast names the one endpoint we call.
						const api = getAuth().api as unknown as CreateOrganizationApi;
						await api.createOrganization({
							body: {
								name: `${user.name || user.email}'s Company`,
								slug: `personal-${user.id}`,
								userId: user.id,
							},
						});
					},
				},
			},
		},

		plugins: [
			// Signs access tokens and publishes the JWKS used to verify them.
			jwt({
				disableSettingJwtHeader: true,
			}),

			// Companies and roles. Roles are owner, admin and member.
			organization({
				creatorRole: "admin",
			}),

			// The OAuth 2.1 authorization server for MCP.
			mcp({
				loginPage: "/sign-in",
				consentPage: "/consent",
				resource: env.MCP_RESOURCE,
				// DCR is the fallback. Registration needs a signed-in user with
				// permission; unauthenticated registration stays off.
				allowDynamicClientRegistration: true,
				allowUnauthenticatedClientRegistration: false,

				// Consent is stored against the user's personal company. A single-company
				// user never sees a company screen, so the redirect is always skipped.
				postLogin: {
					page: "/select-company",
					shouldRedirect: () => false,
					consentReferenceId: async ({ user }) => lookupPersonalCompany(user.id),
				},

				// Puts the consented company into the access token, where the MCP server reads it.
				customAccessTokenClaims: ({ referenceId }) =>
					referenceId ? { [COMPANY_CLAIM]: referenceId } : {},
			}),

			// CIMD is the primary registration method, with the Worker transport above.
			cimd({
				fetchClientMetadataResource: fetchCimdMetadataResource,
				metadataProfile: "mcp-2026-07-28",
			}),
		],
	};
}

// The Worker's auth instance, backed by D1. Created once per Worker env.
const instances = new WeakMap<object, ReturnType<typeof betterAuth>>();

export function getAuth(env: AuthEnv): ReturnType<typeof betterAuth> {
	const existing = instances.get(env);
	if (existing) return existing;

	let instance: ReturnType<typeof betterAuth> | undefined;
	const getInstance = () => {
		if (!instance) throw new Error("Auth is not initialised yet.");
		return instance;
	};
	const lookupPersonalCompany: PersonalCompanyLookup = async (userId) => {
		const row = await env.AUTH_DB.prepare("SELECT organizationId FROM member WHERE userId = ? LIMIT 1")
			.bind(userId)
			.first<{ organizationId: string }>();
		return row?.organizationId;
	};

	instance = betterAuth(buildAuthOptions(env.AUTH_DB, env, getInstance, lookupPersonalCompany));
	instances.set(env, instance);
	return instance;
}
