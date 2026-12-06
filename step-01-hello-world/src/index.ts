interface Env {}
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

function createServer() {
  const server = new McpServer({
    name: "learn-mcp-step-01",
    version: "1.0.0",
  });

  server.registerTool(
    "greet",
    {
      description: "Greet a person by name with a friendly message",
      inputSchema: {
        name: z.string().describe("Name of the person to greet"),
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
      description: "Get the current time, optionally in a specific IANA timezone like Asia/Karachi",
      inputSchema: {
        timezone: z.string().optional().describe("IANA timezone, e.g. Asia/Karachi, UTC"),
      },
    },
    async ({ timezone }) => {
      const tz = timezone || "UTC";
      const now = new Date().toLocaleString("en-US", { timeZone: tz });
      return {
        content: [{ type: "text", text: `Current time in ${tz} is ${now}` }],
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
}  satisfies ExportedHandler<Env>;
