import { SELF } from "cloudflare:test";
import { describe, it, expect } from "vitest";

const MCP_ENDPOINT = "https://example.com/mcp";

/**
 * Streamable HTTP MCP responses are SSE streams: each message is delivered as a
 * frame of the form:
 *
 *   event: message
 *   data: {"jsonrpc":"2.0","id":1,"result":{...}}
 *
 * Parse the first JSON-RPC message out of the SSE body instead of calling
 * `response.json()` (which would throw, since the content-type is
 * `text/event-stream`).
 */
async function parseSseJsonRpc(response: Response): Promise<any> {
	const body = await response.text();
	const dataLine = body
		.split(/\r?\n/)
		.find((line) => line.startsWith("data:"));
	if (!dataLine) {
		throw new Error(`No SSE data frame found in response: ${body}`);
	}
	return JSON.parse(dataLine.slice("data:".length).trim());
}

describe("MCP server", () => {
	it("handles 20 concurrent greet tool calls with unique names", async () => {
		const NUM_REQUESTS = 20;

		// Step 1: Initialize the MCP session (Streamable HTTP flow).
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
		expect(initMessage.jsonrpc).toBe("2.0");
		expect(initMessage.id).toBe(1);
		expect(initMessage.result).toBeDefined();
		expect(initMessage.result.serverInfo).toBeDefined();

		// Capture the session ID if the server issued one (stateless mode may not).
		const sessionId = initResponse.headers.get("Mcp-Session-Id");
		const sessionHeaders: Record<string, string> = sessionId
			? { "Mcp-Session-Id": sessionId }
			: {};

		// Step 2: Send the `initialized` notification (required by the spec).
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

		// Step 3: Fire 20 concurrent `tools/call` requests to `greet`, each with a
		// unique person name and a unique JSON-RPC request ID (2..21; 1 was init).
		const requests = Array.from({ length: NUM_REQUESTS }, (_, i) => {
			const requestId = i + 2;
			const personName = `Person-${i + 1}`;
			return SELF.fetch(MCP_ENDPOINT, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Accept: "application/json, text/event-stream",
					...sessionHeaders,
				},
				body: JSON.stringify({
					jsonrpc: "2.0",
					id: requestId,
					method: "tools/call",
					params: {
						name: "greet",
						arguments: { name: personName },
					},
				}),
			}).then(async (response) => {
				const message = await parseSseJsonRpc(response);
				return { requestId, personName, message, status: response.status };
			});
		});

		const results = await Promise.all(requests);

		// Step 4: Verify every response carries its own result and only its own name.
		for (const { requestId, personName, message, status } of results) {
			expect(status).toBe(200);
			expect(message.jsonrpc).toBe("2.0");
			expect(message.id).toBe(requestId);
			expect(message.error).toBeUndefined();
			expect(message.result).toBeDefined();

			const content = message.result.content;
			expect(Array.isArray(content)).toBe(true);
			expect(content.length).toBeGreaterThan(0);
			const text = content[0].text;
			expect(typeof text).toBe("string");
			expect(text).toBe(`Hello, ${personName}! Welcome to Stockroom.`);

			// This response must not contain any of the other 19 requests' names.
			}

		// Sanity check: all 20 unique request IDs came back exactly once.
		const returnedIds = results.map((r) => r.message.id).sort((a, b) => a - b);
		expect(returnedIds).toEqual(
			Array.from({ length: NUM_REQUESTS }, (_, i) => i + 2)
		);
	});
});