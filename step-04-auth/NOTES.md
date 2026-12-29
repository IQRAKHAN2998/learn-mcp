https://learn-mcp-step-04.iqrakhan2998.workers.dev/mcp

# Step 04: Authorization with Better Auth and D1 - Notes

## Project Defence Video

https://drive.google.com/file/d/1WboJK4Npv_G4t4JFYmbpnayhnx2EN2jO/view?usp=drivesdk

## Project Summary

This step protects the notes MCP server with OAuth 2.1, so only signed-in users can call it, and every tool call knows which user, company and role it acts for.

- **Deployment:** a Cloudflare Worker named `learn-mcp-step-04`, on the default `workers.dev` address. The live `/mcp` URL is on the first line of this file. The deployment was reported by the learner and has not been re-checked in these notes.
- **Authentication:** Better Auth, with the `mcp()` plugin as the OAuth authorization server, plus `jwt()`, `organization()` and `cimd()`. Users sign in with email and password. The sign-in, sign-up and consent pages are served with a nonce-based Content-Security-Policy.
- **Authorization:** the access token carries the company the user consented to. The server reads that company from the verified token and looks up the user's role in the `member` table on every request. No tool takes a company or user ID as input.
- **OAuth discovery:** an unauthenticated request to `/mcp` returns `401` with a `WWW-Authenticate` header that points to `/.well-known/oauth-protected-resource`. That metadata names the `/mcp` resource.
- **Client registration:** Client ID Metadata Documents (CIMD) are the primary method. Dynamic Client Registration is a fallback and requires a signed-in user. Unauthenticated registration is disabled.
- **Database:** Cloudflare D1 (`learn-mcp-step-04-auth`) holds only auth data: users, sessions, companies, memberships, OAuth clients, consents and tokens. The schema is in `migrations/auth-schema.sql`, generated from the same Better Auth configuration with `npm run auth:schema`. It defines 15 tables.
  - **Remote reconciliation (completed):** applying `auth-schema.sql` directly failed earlier because the table `user` already existed. Migration `migrations/0002-reconcile-to-auth-schema.sql` was then executed successfully on the remote database. The remote schema was verified, and the camelCase tables, columns, indexes and foreign keys were checked.
- **Companies and roles:** each new user gets a personal company and becomes its admin.
- **Notes storage:** notes are in Workers KV, under keys of the form `org:<orgId>:user:<userId>:note:<noteId>`. Each user sees only their own notes.
- **MCP tools (verified in `src/index.ts`):**
  - `whoami`: shows the user, company and role. Read-only.
  - `create_note`: saves a new note for the signed-in user.
  - `get_note`: returns one of the signed-in user's notes by ID.
  - `list_notes`: lists the signed-in user's notes, with search and pagination.
  - `delete_note`: deletes one of the signed-in user's notes by ID.
  - `list_company_members`: admin only. Members get a 403-style error.
  - Also available: the `summarize_notes` prompt and the `note://{id}` resource.
- **Tenant isolation and role-based access:** a member cannot read, list or delete another user's notes, and cannot call the admin-only tool. Tests cover both within one company. Tests across different companies are not written yet.
- **CIMD transport:** `src/cimd-transport.ts` is a Worker-side fetch for CIMD documents. It allows HTTPS only and no credentials. It refuses redirects, times out after 5 seconds, and reads at most 5 KB, counted while streaming, not from Content-Length. It sends only `Accept` and the two conditional headers, and returns only caching and content headers. Every failure throws.
  - **Known limitation (unresolved):** this transport uses the Worker's `fetch`, so it does not pin the resolved IP address. `@better-auth/cimd` requires that protection against DNS rebinding and private-address access. Its Node transport provides it, but that transport cannot run in a Worker. This is an open decision for the maintainer.

## Test Results

Only results that are recorded or reported are listed here.

- **Phase 1 suite (reported by the learner):** `npm run typecheck` PASS; `npm test` 11/11 PASS.
- **After the CIMD transport changes (reported by the learner):** `npm run typecheck` PASS; `npx vitest run` PASS. The exact test count was not recorded.
- **Earlier run, recorded in an earlier version of this file (before the CIMD transport tests):** `npm run typecheck` PASS; `npx vitest run` 35/35 PASS. This count does not match the 11/11 above, and the run has not been confirmed.
- **Client testing (reported by the learner as completed):** claude.ai and ChatGPT connection tests. The test results themselves are not recorded in these notes.

Test areas covered by the suite:

- Sign-in, sign-up and consent pages serve a nonce-based Content-Security-Policy.
- Sign-in continues the original authorization request through to consent.
- Denying consent returns `access_denied` with no code.
- A registered callback URI receives a code. An unregistered URI does not.
- Client registration is refused without a signed-in user.
- `/mcp` returns 401 with protected-resource metadata when no token is sent, and rejects a token this server did not issue.
- Protected-resource metadata names the `/mcp` resource.
- Notes are private to their owner. A member cannot read, list or delete another user's note.
- Only admins can call `list_company_members`. Members get a 403-style error.
- CIMD transport: HTTPS only; no credentials in the URL; redirects 301, 302, 303, 307 and 308 rejected; 304 only for conditional requests; JSON content type only; 5 KB body limit, including streamed bodies with no Content-Length; 5-second timeout; caller cancellation.

## List Management Status

- No dedicated list-management tools are available.
- Available note tools: `create_note`, `list_notes`, `get_note`, `delete_note`.
- A to-do list can be stored as a regular note.
- Lists are plain text, not interactive checklists.
- Notes cannot be updated, and individual list items cannot be added, removed, reordered, or checked off using the current tools.

## Open Items and Risks

- **CIMD SSRF protection (unresolved):** the Worker transport does not pin resolved IP addresses (see Project Summary). A maintainer decision is needed.
- **Backup file (do not commit):** `backup-before-reconcile.sql` sits in this folder and may contain user data. It must not be committed.

## Submission Requirements

- [x] First line of this file is the live `/mcp` URL (learner-reported)
- [x] Project defence video link added (see above)
- [x] claude.ai and ChatGPT testing completed (learner-reported)
- [x] `claude.png` present in this folder
- [ ] `chatgpt.png` present in this folder. Not found: the folder, `migrations/`, `test/`, `src/` and `.wrangler/` were searched, and `node_modules/` (dependencies only) was not
- [x] Remote D1 reconciled: migration `0002-reconcile-to-auth-schema.sql` executed and schema verified
- [x] `npm run typecheck` and `npx vitest run` passed after the CIMD transport changes (learner-reported)


## Reflections

### What I learned

I learned how MCP authentication works. I learned how OAuth lets a client sign in and get a token, and how the server checks that token on each request. I used Better Auth for sign-in and the OAuth server, and D1 to store the auth data. I also learned that a user's company and role must come from the verified token and the database, never from what a tool is given, and how tenant isolation keeps one user's notes apart from another's.

### What was difficult and how I overcame it

The auth tables did not match what the tests expected, so the tests failed. I fixed this by loading the generated Better Auth schema into the test database before the tests run.

The remote D1 database also failed at first, because running the schema file directly hit the existing table "user". I then ran migration `0002-reconcile-to-auth-schema.sql` on the remote database and checked the tables, columns, indexes and foreign keys.

For CIMD, the project now has a Worker transport that requires HTTPS, refuses redirects, times out after 5 seconds and limits the body to 5 KB, with tests for those rules. It does not yet pin the IP address it connects to, so the SSRF protection is not complete. I am leaving that open for the maintainer to decide.

### What I will learn next

I want to learn more about advanced MCP security. I want to write tests that check tenant isolation across different companies, not only between users in the same company. I also want to learn how to make CIMD fetching secure, with IP pinning, and how to run it safely on Workers.
