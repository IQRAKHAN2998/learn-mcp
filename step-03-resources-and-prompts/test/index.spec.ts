
import { SELF } from "cloudflare:test";
import { describe, it, expect } from "vitest";

const MCP_ENDPOINT = "https://example.com/mcp";

async function parseSseJsonRpc(response: Response): Promise<any> {
  const body = await response.text();
  const dataLine = body
    .split(/\r?\n/)
    .find((line) => line.startsWith("data:"));

  if (!dataLine) {
    throw new Error(`No SSE data frame found: ${body}`);
  }

  return JSON.parse(dataLine.slice("data:".length).trim());
}

describe("MCP Notes tools, resources and prompts", () => {
  it("creates, lists, retrieves, reads, prompts and deletes a note", async () => {
    const initResponse = await SELF.fetch(MCP_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "test-client", version: "1.0.0" },
        },
      }),
    });

    expect(initResponse.status).toBe(200);
    const initMessage = await parseSseJsonRpc(initResponse);
    expect(initMessage.result.serverInfo).toBeDefined();

    const sessionId = initResponse.headers.get("Mcp-Session-Id");
    const sessionHeaders: Record<string, string> = sessionId
      ? { "Mcp-Session-Id": sessionId }
      : {};

    const initializedResponse = await SELF.fetch(MCP_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...sessionHeaders,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        method: "initialized",
      }),
    });

    expect(initializedResponse.status).toBe(202);

    let requestId = 2;

    async function callTool(name: string, args: Record<string, unknown>) {
      const response = await SELF.fetch(MCP_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...sessionHeaders,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: requestId++,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      });

      expect(response.status).toBe(200);
      const message = await parseSseJsonRpc(response);
      expect(message.error).toBeUndefined();
      return message.result;
    }

    async function callResourceRequest(
      method: string,
      params: Record<string, unknown> = {}
    ) {
      const response = await SELF.fetch(MCP_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...sessionHeaders,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: requestId++,
          method,
          params,
        }),
      });

      expect(response.status).toBe(200);
      const message = await parseSseJsonRpc(response);
      expect(message.error).toBeUndefined();
      return message.result;
    }

    // Create a note
    const created = await callTool("create_note", {
      title: "MCP Test Note",
      content: "This is a test note.",
      category: "study",
    });

    expect(created.structuredContent.success).toBe(true);
    const noteId = created.structuredContent.note.id;
    expect(noteId).toBeTruthy();

    // List registered prompts
    const prompts = await callResourceRequest("prompts/list");

    expect(
      prompts.prompts.some(
        (prompt: { name: string }) =>
          prompt.name === "summarize_notes"
      )
    ).toBe(true);

    // Get summarize_notes prompt without optional tag
    const defaultPrompt = await callResourceRequest("prompts/get", {
      name: "summarize_notes",
      arguments: {},
    });

    expect(defaultPrompt.messages.length).toBeGreaterThan(0);
    expect(defaultPrompt.messages[0].content.text).toContain(
      "summarize my saved notes"
    );

    // Get summarize_notes prompt with optional tag
    const taggedPrompt = await callResourceRequest("prompts/get", {
      name: "summarize_notes",
      arguments: {
        tag: "study",
      },
    });

    expect(taggedPrompt.messages[0].content.text).toContain("study");

    // List resource templates
    const templates = await callResourceRequest(
      "resources/templates/list"
    );

    expect(
      templates.resourceTemplates.some(
        (resource: { uriTemplate: string }) =>
          resource.uriTemplate === "note://{id}"
      )
    ).toBe(true);

    // List available note resources
    const listedResources = await callResourceRequest("resources/list");

    expect(
      listedResources.resources.some(
        (resource: { uri: string }) =>
          resource.uri === `note://${noteId}`
      )
    ).toBe(true);

    // Read note resource
    const resourceRead = await callResourceRequest("resources/read", {
      uri: `note://${noteId}`,
    });

    expect(resourceRead.contents[0].text).toBe(
      "This is a test note."
    );

    // List notes using tool
    const listed = await callTool("list_notes", { limit: 20 });
    expect(
      listed.structuredContent.notes.some(
        (note: { id: string }) => note.id === noteId
      )
    ).toBe(true);

    // Get the note using tool
    const retrieved = await callTool("get_note", { id: noteId });
    expect(retrieved.structuredContent.note.title).toBe("MCP Test Note");
    expect(retrieved.structuredContent.note.content).toBe(
      "This is a test note."
    );

    // Delete the note
    const deleted = await callTool("delete_note", { id: noteId });
    expect(deleted.structuredContent.success).toBe(true);
    expect(deleted.structuredContent.deletedId).toBe(noteId);

    // Confirm that the deleted note cannot be retrieved
    const missing = await callTool("get_note", { id: noteId });
    expect(missing.isError).toBe(true);
    expect(missing.structuredContent.error).toBe("NOTE_NOT_FOUND");
  });
});
