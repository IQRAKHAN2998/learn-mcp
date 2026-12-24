import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

interface Env {}

function createServer() {
  const server = new McpServer({
    name: "learn-mcp-step-01",
    version: "1.0.0",
  });

  server.registerTool(
    "greet",
    {
      description:
        "Return a friendly greeting for one person. Use when the user asks to greet, welcome or say hello to someone by name.",
      inputSchema: {
        name: z
          .string()
          .trim()
          .min(1)
          .describe("The person's name, for example 'Ayesha'. Required."),
      },
    },
    async ({ name }) => {
      return {
        content: [{ type: "text", text: `Hello, ${name}! Welcome to Stockroom.` }],
      };
    }
  );

  server.registerTool(
    "get_time",
    {
      description:
        "Return the current date and time. Use when the user asks what time or date it is, optionally in a named place's timezone. Returns UTC when no timezone is given.",
      inputSchema: {
        timezone: z
          .string()
          .optional()
          .describe(
            "IANA timezone name such as 'Asia/Karachi', 'Europe/London' or 'America/New_York'. Omit it for UTC."
          ),
      },
    },
    async ({ timezone }) => {
      const tz = timezone?.trim() || "UTC";
      const now = new Date();
      let formatted: string;
      try {
        formatted = new Intl.DateTimeFormat("en-US", {
          timeZone: tz,
          dateStyle: "full",
          timeStyle: "long",
        }).format(now);
      } catch {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Unknown timezone '${tz}'. Use an IANA name such as 'Asia/Karachi' or 'UTC'.`,
            },
          ],
        };
      }
      return {
        content: [
          {
            type: "text",
            text: `Current time in ${tz}: ${formatted} (ISO ${now.toISOString()})`,
          },
        ],
      };
    }
  );

  return server;
}

const handler = createMcpHandler(createServer);

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
