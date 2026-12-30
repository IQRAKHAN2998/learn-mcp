import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// Deliberately poor design: vague name, description and input.
export function registerBadNoteTool(server: McpServer) {
  server.registerTool(
    "note",
    {
      description: "Do something with a note",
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
