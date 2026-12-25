import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// Deliberately poor design: vague name and input, with no description.
export function registerBadNoteTool(server: McpServer) {
  server.registerTool(
    "note",
    {
      inputSchema: {
        text: z.string(),
      },
    },
    async ({ text }) => {
      return {
        content: [
          {
            type: "text",
            text: `Note operation completed: ${text}`,
          },
        ],
      };
    }
  );
}
