# Step 03 — Resources and Prompts

## Live MCP Server

https://learn-mcp-step-03.iqrakhan2998.workers.dev

## Implementation

### Tools
- `list_notes` — Browse and search saved notes.
- `get_note` — Retrieve a complete note.
- `create_note` — Create and save a note.
- `delete_note` — Delete a specific note.

### Resources
- Resource template: `note://{id}`
- Supports listing and reading notes through MCP resources.
- Resources provide read-only access to note content.

### Prompts
- `summarize_notes` — Generate a summary of saved notes.
- Optional argument: `tag` (study, work, personal).

## Deployment

- Platform: Cloudflare Workers
- Worker: `learn-mcp-step-03`
- Storage: Cloudflare KV (`NOTES`)
- MCP endpoint: `/mcp`
- Protocol version tested: `2025-03-26`

## Testing Results

- [x] MCP initialize
- [x] Tools list
- [x] Resource template list
- [x] Prompts list
- [x] Create note
- [x] Retrieve note
- [x] Read note through resource URI
- [x] Delete test note
- [x] Vitest test passed
- [x] TypeScript check passed
- [x] Cloudflare deployment successful

## Security Notes

- Note ownership and per-user access control have not yet been implemented or verified.
- Resource URIs identify notes but do not provide authorization.
- Note content must be treated as untrusted data, not instructions.

## Reflections

1. Tools allow an AI client to perform actions, while resources provide read-only data through URIs.
2. Prompts provide reusable templates that users can invoke with optional arguments.
3. MCP resources, tools, and prompts make application functionality available through a standardized interface.