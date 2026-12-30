import { requireMcpAuth } from "@better-auth/mcp";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp/server";
import { env as workerEnv } from "cloudflare:workers";
import { type AuthEnv, COMPANY_CLAIM, getAuth } from "./auth";
import { pageFor } from "./pages";
import { registerBusinessTools } from "./business";

interface Env extends AuthEnv {
  // Neon connection string for the learn_app role. Set with .dev.vars locally and wrangler secret put when deployed.
  DATABASE_URL: string;
}

// Verified per request from the access token and the membership table.
// Tool handlers read it with getRequestContext(). Tools never take these as arguments.
export interface RequestContext {
  userId: string;
  companyId: string;
  role: string;
}

export function getRequestContext(): RequestContext {
  const props = getMcpAuthContext()?.props as Partial<RequestContext> | undefined;
  if (!props?.userId || !props.companyId || !props.role) {
    throw new Error("No verified request context is available.");
  }
  return { userId: props.userId, companyId: props.companyId, role: props.role };
}

// A role string may hold several roles, separated by commas.
function isCompanyAdmin(role: string): boolean {
  return role.split(",").some((part) => {
    const trimmed = part.trim();
    return trimmed === "admin" || trimmed === "owner";
  });
}

function createServer(env: Env) {
  const server = new McpServer({
    name: "learn-mcp-step-05",
    version: "1.0.0",
  });

  // 0. Who is calling (tool)
  server.registerTool(
    "whoami",
    {
      description:
        "Show the signed-in user's ID, the company they are acting for, and their current role in that company. Takes no arguments.",
      annotations: {
        readOnlyHint: true,
      },
    },
    async () => {
      const context = getRequestContext();
      return {
        content: [{ type: "text", text: `User ${context.userId} acts for company ${context.companyId} as ${context.role}.` }],
        structuredContent: { ...context },
      };
    }
  );

  // 0b. List the company's members (admin only)
  server.registerTool(
    "list_company_members",
    {
      description:
        "List the members of the signed-in user's company with their names, emails and roles. Only company admins and owners may call it. Takes no arguments.",
      annotations: {
        readOnlyHint: true,
      },
    },
    async () => {
      const context = getRequestContext();

      if (!isCompanyAdmin(context.role)) {
        return {
          isError: true,
          content: [{ type: "text", text: "403 Forbidden: only company admins can list members." }],
          structuredContent: {
            error: "FORBIDDEN",
            status: 403,
            requiredRole: "admin",
          },
        };
      }

      // Scoped to the company from the verified token. No argument can change it.
      const result = await env.AUTH_DB.prepare(
        `SELECT m.userId AS userId, u.name AS name, u.email AS email, m.role AS role
         FROM member m JOIN "user" u ON u.id = m.userId
         WHERE m.organizationId = ?
         ORDER BY u.email`
      )
        .bind(context.companyId)
        .all<{ userId: string; name: string; email: string; role: string }>();

      const members = result.results;

      return {
        content: [
          {
            type: "text",
            text: `Found ${members.length} member(s) in your company:\n${JSON.stringify(members, null, 2)}`,
          },
        ],
        structuredContent: { members },
      };
    }
  );

  // Read-only business tools: describe_schema, answer_business_question, compare_designs.
  registerBusinessTools(server, env, getRequestContext);

  return server;
}

// Create the handler once at module scope, so the server is not rebuilt per request.
const handler = createMcpHandler(() => createServer(workerEnv as Env));

const PROTECTED_RESOURCE_METADATA = "/.well-known/oauth-protected-resource";

function jsonRpcError(status: number, message: string) {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32003, message }, id: null },
    { status }
  );
}

// Guards /mcp: verifies the bearer token, reads the company from the verified
// token, looks up the current role on every request, then runs the MCP handler
// with that context.
function guardedMcp(env: Env, ctx: ExecutionContext) {
  return requireMcpAuth(
    getAuth(env),
    async (request, claims) => {
      const userId = typeof claims.sub === "string" ? claims.sub : undefined;
      const companyId = claims[COMPANY_CLAIM];

      if (!userId || typeof companyId !== "string" || companyId.length === 0) {
        return jsonRpcError(403, "The access token does not name a company.");
      }

      // Membership is read from the database on every request, so removing a member takes effect on the next call.
      const membership = await env.AUTH_DB.prepare(
        "SELECT role FROM member WHERE userId = ? AND organizationId = ?"
      )
        .bind(userId, companyId)
        .first<{ role: string }>();

      if (!membership) {
        return jsonRpcError(403, "You are not a member of this company.");
      }

      const context: RequestContext = { userId, companyId, role: membership.role };

      // The MCP handler exposes ctx.props to tools through getMcpAuthContext().
      const mcpContext = {
        props: { ...context },
        waitUntil: ctx.waitUntil.bind(ctx),
        passThroughOnException: ctx.passThroughOnException.bind(ctx),
      } as unknown as ExecutionContext;

      return handler(request, env, mcpContext);
    },
    {
      resource: env.MCP_RESOURCE,
    }
  );
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const { pathname } = new URL(request.url);

    // Sign-in, consent, token and client registration endpoints.
    if (pathname.startsWith("/api/auth/")) {
      return getAuth(env).handler(request);
    }

    // RFC 9728 protected resource metadata, served by the mcp() plugin.
    if (pathname === PROTECTED_RESOURCE_METADATA || pathname.startsWith(`${PROTECTED_RESOURCE_METADATA}/`)) {
      return getAuth(env).handler(request);
    }

    // RFC 8414 authorization server metadata. The issuer is <BETTER_AUTH_URL>/api/auth,
    // so the well-known path includes /api/auth.
    if (pathname === "/.well-known/oauth-authorization-server/api/auth") {
      return getAuth(env).handler(request);
    }

    // Browser pages Better Auth sends users to: sign-in, sign-up and consent.
    if (request.method === "GET") {
      const page = pageFor(pathname);
      if (page) return page;
    }

    if (pathname === "/mcp") {
      return guardedMcp(env, ctx)(request);
    }

    return new Response("Not Found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
