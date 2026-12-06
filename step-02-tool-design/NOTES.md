https://learn-mcp-step-02.iqrakhan2998.workers.dev/mcp

# Step 02 - Tool Design

## Deployment
- Worker Name: learn-mcp-step-02
- MCP URL: https://learn-mcp-step-02.iqrakhan2998.workers.dev/mcp
- Cloudflare KV Binding: NOTES
- KV Namespace ID: 2cddc55a8061414f8e7d7abca7128172

## MCP Tools

1. create_note
   Creates and saves a new note.

2. list_notes
   Lists and searches saved notes using query and cursor pagination.

3. get_note
   Retrieves a complete note using its ID.

4. delete_note
   Deletes a note using its ID.

## Verification

- pnpm test --run: Passed
- pnpm typecheck: Passed
- Cloudflare deployment: Successful
- MCP Inspector: All 4 tools tested successfully.
- Claude: list_notes and get_note tested successfully.
- ChatGPT: Step 02 MCP connector tested successfully.
- Updated tool responses return complete note details.

## Screenshots

- claude.png - Claude MCP connector test
- chatgpt.png - ChatGPT MCP connector test
- chatgpt2.png - ChatGPT MCP connector test

## Tool Design

See TOOL_DESIGN.md for the good and bad tool design comparison.


## Reflection

What I learned: I learned how to design MCP tools with clear descriptions, schemas and structured outputs.

What was hard and how I got past it: I faced an issue with incomplete tool responses and fixed it by improving the text output.

What I will learn next: I will learn MCP Resources and Prompts in Step 03.