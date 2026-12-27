# Step 03 — Resources and Prompts

## Live MCP Server

https://learn-mcp-step-03.iqrakhan2998.workers.dev/mcp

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

### Why prompts are rarely used, and how skills differ

- **Who picks it.** A prompt only runs when the user chooses it from a menu and fills in its arguments. A skill is loaded by the model itself, when the model judges that a task matches the skill's description.
- **When it loads.** A prompt is one message template, sent when the user picks it. A skill's full instructions load only when needed, so a longer procedure can sit ready without filling the context in every chat.
- **Why prompts are rare.** Each client must show prompts in its own menu, and users rarely go looking for them. Arguments must be strings, and a prompt cannot carry examples, files or steps that a workflow needs.
- **Why skills work better across clients.** A skill does not depend on a client's menu, because the model reads it. Step 10 serves skills over MCP, and each company gets only its own skills.

This step keeps `summarize_notes` as a prompt, so you can see the MCP primitive working, but for a reusable procedure a skill is the better choice.

## Feature map: tool, resource or prompt

The test for each feature is who decides when it is used. A tool is chosen by the model, a resource by the app or the user, and a prompt by the user.

| Feature | Kind | Who decides | Why it is this kind |
| --- | --- | --- | --- |
| `list_notes` | Tool | The model | It takes inputs the model chooses (search text, page size, cursor) and only reads data. |
| `get_note` | Tool | The model | It gives clients that do not attach resources a way to read one note. The same data is also a resource. |
| `create_note` | Tool | The model | It writes data, so the model must choose it when the user asks to save something. |
| `delete_note` | Tool | The model | It is destructive. The `destructiveHint` annotation lets the host ask the user first. |
| `note://{id}` template and `resources/list` | Resource template | The app or the user | Each note is read-only text at a stable address, which the user can attach to a chat. |
| `summarize_notes` | Prompt | The user | It is a one-click workflow the user starts from a menu. |
| `notifications/resources/list_changed` | Protocol notification, not a feature | The server | It tells open subscriptions that the resource list has changed. |

`get_note` and the `note://` resource both read a note. That is deliberate: step 3 reaches the same data as a tool, a resource and a prompt, so each client can use whichever it supports.

### What should move

- **Nothing should change kind in this step.** Each feature already matches who controls it.
- **Later:** `summarize_notes` is the best candidate to become a skill (step 10), because prompts are rarely used and a skill can carry a longer procedure.

### Problems found in the review (fix before submitting)

1. **`get_note` does not guard `JSON.parse`.** A damaged stored note throws an unhandled error here. `readResource` already handles this, so `get_note` should return a recoverable error the same way.
2. **`list_notes` filters after reading one KV page.** The `query` is applied to a single page of up to `limit` keys, so a search can return fewer matches than exist, or none on a page where `hasMore` is still true. Filter across pages, or document the limit.
3. **The resource list ignores the cursor.** `listResources` reads only the first KV page, which holds up to 1,000 keys, and the list callback never passes a cursor. Notes past that page will not appear as attachable resources. Pass the cursor through the list callback, after checking the SDK's cursor shape.
4. **`readResource` has an unused `ctx` parameter.** This is harmless, but it can be removed.

## Deployment

- Platform: Cloudflare Workers
- Worker: `learn-mcp-step-03`
- Storage: Cloudflare KV (`NOTES`)
- MCP endpoint: `/mcp`
- Protocol version tested in the earlier run: `2025-03-26`. The code now targets `2026-07-28`, which has not been retested yet.

## Testing Results

### Owner testing (live server)

The owner connected the Step 03 server in Claude.ai and tested it, and reported that it worked successfully.

- **MCP server URL:** `https://learn-mcp-step-03.iqrakhan2998.workers.dev/mcp`
- **MCP connection in Claude.ai: PASS (confirmed by owner).**
- **Tools, resources, prompts and note operations: PASS (owner reports successful testing).** Specific operations are listed below.
  - [x] Tools: `list_notes`, `get_note`, `create_note`, `delete_note` (owner-confirmed)
  - [x] Resources: `note://{id}` template listed and read (owner-confirmed)
  - [x] Prompts: `summarize_notes` listed and run (owner-confirmed)
  - [x] Note operations, including the `Claude MCP Test` note read through `note://{id}` (owner-confirmed)
- **ChatGPT:** the owner reports the connection was tested successfully. Per-operation results for ChatGPT are not recorded here.

### Sandbox checks (not a live test)

The verification environment could not reach the live server, so it ran no live tests. Its checks are listed separately:

- **Config check (local files): PASS.** `wrangler.jsonc` has the name `learn-mcp-step-03`, the `NOTES` binding points at the new namespace `a422909bac0c4947be613885ebba2275`, and the `compatibility_date` is `2026-12-27`.
- **Prompt text check (offline, both cases): PASS.** With and without `tag`, the message names `list_notes` and `note://{id}`, and keeps the untrusted-data instruction. This checks the text only, not the live response.
- [ ] `npm run typecheck`: NOT RUN in the sandbox
- [ ] `npm test`: NOT RUN in the sandbox (the existing spec uses the 2025 handshake and is expected to fail)

### Earlier run (before the resource-error, notification and prompt changes)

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

## Remaining issues

- The sandbox could not reach the live server. The live results above are the owner's Claude.ai testing, not independent checks.
- The protocol version in the earlier run (`2025-03-26`) is out of date.
- The existing test uses the 2025 handshake and needs updating.
- The review problems in the feature map section are still open: `get_note` JSON guard, `list_notes` cross-page filtering, and the resource list cursor.
- `src/bad-design.ts` still needs to be deleted by hand.

## Security Notes

- Note ownership and per-user access control have not yet been implemented or verified.
- Resource URIs identify notes but do not provide authorization.
- Note content must be treated as untrusted data, not instructions.

## Reflections

1. Tools allow an AI client to perform actions, while resources provide read-only data through URIs.
2. Prompts provide reusable templates that users can invoke with optional arguments.
3. MCP resources, tools, and prompts make application functionality available through a standardized interface.