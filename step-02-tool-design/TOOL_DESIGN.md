# Good vs Bad MCP Tool Design

## Bad Design

The `note` tool has a vague name and no description. Its single `text` input does not explain whether the user wants to create, read, list, or delete a note. This makes tool selection difficult for an AI model.

## Good Design

The Step 02 tools use clear, specific names:

- `list_notes`: Find and browse saved notes.
- `get_note`: Retrieve a specific note.
- `create_note`: Save a new note.
- `delete_note`: Delete a specific note.

Each tool has a clear description, validated input schema, and appropriate annotations.

## Why the good design gets selected correctly

An AI model chooses a tool by reading each tool's name, description, and input schema, then matching them against the user's request. Three things make the good design easier to match correctly.

**Clear names.** `list_notes`, `get_note`, `create_note`, and `delete_note` each say the action and the object, using words users actually say. The bad tool, `note`, could mean any of these, so the model has to guess.

**Specific descriptions.** Each good description says when to use the tool and when not to. For example, `get_note` says to use it after `list_notes`, and `delete_note` says to use it only when the user clearly asks to delete a note. The bad tool has no description, so the model has nothing to match against.

**Strict input schemas.** The good tools require specific fields, limit string lengths, and use enums for fixed choices, such as `category`. A model can see exactly what a valid call looks like, so it is less likely to send vague or invalid arguments. The bad tool accepts any `text` string, so the model can call it for almost anything and the server must guess what the caller wanted.

Fewer ambiguous options means fewer wrong calls, fewer wasted turns, and fewer cases where the wrong tool changes or deletes data.
