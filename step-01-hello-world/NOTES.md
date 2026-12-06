# Live MCP Server

https://learn-mcp-step-01.iqrakhan2998.workers.dev/mcp

## Project Overview

This is a remote MCP server built with TypeScript, Cloudflare Workers, and the MCP SDK.

### Available Tools

- `greet` — Greets a person by name.
- `get_time` — Returns the current time in a specified timezone.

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

## Run Locally

```bash
pnpm install
pnpm dev
```

Local MCP endpoint: `http://localhost:8787/mcp`

## Type Check

```bash
pnpm typecheck
```

## Run Tests

```bash
pnpm test
```

The test verifies 20 concurrent `greet` tool calls with different names.

## Deploy to Cloudflare

```bash
pnpm deploy
```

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