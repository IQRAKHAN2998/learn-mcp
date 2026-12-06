# Good vs Bad MCP Tool Design

## Bad Design

The `note` tool has a vague name and description. Its single `text` input does not explain whether the user wants to create, read, list, or delete a note. This makes tool selection difficult for an AI model.

## Good Design

The Step 02 tools use clear, specific names:

- `list_notes`: Find and browse saved notes.
- `get_note`: Retrieve a specific note.
- `create_note`: Save a new note.
- `delete_note`: Delete a specific note.

Each tool has a clear description, validated input schema, and appropriate annotations.

## What I Learned

Clear tool names, descriptions, and input schemas help AI models select the correct tool and use it safely.
