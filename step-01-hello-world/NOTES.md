# Live MCP Server

https://learn-mcp-step-01.iqrakhan2998.workers.dev/mcp

## Project Overview

This is a remote MCP server built with TypeScript, Cloudflare Workers, and the MCP SDK.

### Available Tools

- `greet` — Greets a person by name. Input: `name` (required, non-empty).
- `get_time` — Returns the current time, in UTC or in an IANA timezone such as `Asia/Karachi`. Input: `timezone` (optional). An unknown timezone returns a tool error.

## What I Learned

| Name | Use |
|---|---|
| Cloudflare | MCP server deploy karne ka platform. |
| Cloudflare Workers | Serverless hosting service. |
| Wrangler CLI | Server ko deploy karne ka tool. |
| MCP Inspector | MCP server connect aur tools test karne ka tool. |
| workers.dev | Deployed server ka public URL domain. |
| MCP SDK | MCP server aur tools create karne ke liye. |
| Vitest | Automated testing ke liye. |
| Zod | Input validation ke liye. |
| Cloudflare Vitest Plugin | Cloudflare Workers ki testing ke liye. |

## Setup

Requirements: Node.js 24.22.1 or later, and pnpm.

```bash
pnpm install
```

`wrangler` must be version 4.177.0 or later. Older versions do not support the `compatibility_date` in `wrangler.jsonc` and fail at startup with "newest date supported by this server binary".

## Run Locally

```bash
pnpm dev
```

Local MCP endpoint: `http://localhost:8787/mcp`

## Type Check

```bash
pnpm typecheck
```

## Run Tests

```bash
pnpm exec vitest run
```

The test verifies 20 concurrent `greet` tool calls with different names, and that each response carries only its own name. Use `vitest run` (not `pnpm test`, which watches for file changes).

## Test with the MCP Inspector

Run the server with `pnpm dev`, then in a second terminal:

```bash
npx @modelcontextprotocol/inspector --cli http://localhost:8787/mcp --method tools/list
npx @modelcontextprotocol/inspector --cli http://localhost:8787/mcp --method tools/call --tool-name greet --tool-arg name=Ayesha
npx @modelcontextprotocol/inspector --cli http://localhost:8787/mcp --method tools/call --tool-name get_time --tool-arg timezone=Asia/Karachi
```

Or open the Inspector UI with `npx @modelcontextprotocol/inspector`, choose **Streamable HTTP**, and enter the URL above.

## Deploy to Cloudflare

Log in once, then deploy:

```bash
pnpm exec wrangler login
pnpm deploy
```

The deploy output prints the Worker URL. The MCP URL is that URL plus `/mcp`.

## Troubleshooting

- **`fetch failed` in the Inspector:** `pnpm dev` is not running, or the URL is wrong. Check for `Ready on http://localhost:8787`.
- **`Method not allowed` in the browser:** expected. The `/mcp` endpoint accepts POST only, so open it through the Inspector, not the browser address bar.
- **Compatibility date error:** update Wrangler with `pnpm add -D wrangler@latest`, then run `pnpm typecheck`.

## Architecture

- Uses `createMcpHandler` from `agents/mcp/server`.
- Creates a fresh MCP server for each request.
- Keeps the handler at module level.
- Uses Streamable HTTP at the `/mcp` endpoint.

## Screenshots

- `claude.png` — Successful greet tool call in Claude.
- `chatgpt.png` — Successful greet tool call in ChatGPT.

## Reflection

1. **What I learned:** I learned how to build and deploy a remote MCP server with two tools: `greet` and `get_time`.

2. **Hardest challenge and how I solved it:** I faced issues with MCP SDK compatibility and API rate limits. I fixed the code and configured the API settings.

3. **What I want to learn next:** I want to learn how to build more advanced MCP servers and connect them with different AI applications.
