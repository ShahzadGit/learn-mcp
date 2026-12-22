Live MCP URL: https://learn-mcp-step-03.shahzad-btm.workers.dev/mcp

# Step 03 notes: Resources and Prompts

## Why MCP prompts are rarely used today, and how a skill differs

An MCP prompt is still part of the spec, but it only helps if the app shows it in a menu, and the user knows it is there and picks it. Apps differ in how, and whether, they show prompts, so a server can't rely on them.

A skill served over MCP (step 10) does a similar job in a different way:

- **Who picks it:** the user picks a prompt. The model picks a skill, by matching its short description to the task.
- **When it loads:** a prompt's whole message enters the chat when the user runs it. With a skill, the model sees only the name and description at first, and reads the full instructions when a task needs them.
- **Why it works better across clients:** a skill doesn't need a menu or a user who knows about it. Its files are ordinary resources (`skill://`), so an app that supports skills reads them the same way it reads a note here. Support for skills is still rolling out too, so the tools remain the path that works everywhere.

In this server, `summarize_notes` is a prompt because a manager starts it on purpose. If the model should also know how to summarize notes when someone just asks, that belongs in a skill.

## Tool, resource or prompt?

The question for each feature is: **who should decide when it is used?** The model decides for tools, the app or user for resources, and the user for prompts.

| Feature | What it is | Why |
| --- | --- | --- |
| `create_note` | Tool | It changes data, and the model works out the title, text and category from what the user said. Resources are read-only, and a prompt only builds a message. |
| `delete_note` | Tool | It changes data and can't be undone. Only a tool can carry `destructiveHint`, which tells the app to ask the user first. |
| `list_notes` | Tool | The model needs it in the middle of a task, to find a note's ID. It takes inputs the model chooses (`limit`, `cursor`). |
| `get_note` | Tool | It lets the model fetch a note it has decided it needs, without the user attaching anything. |
| The list of notes (`resources/list`) | Resource list | It fills the app's attach menu, so a person can choose a note. It shows the newest 50. |
| `note://{id}` | Resource | It is read-only text at a fixed address, which a rep attaches on purpose. |
| `summarize_notes` | Prompt | A manager starts it on purpose, and it saves them typing the same request each time. It doesn't read any notes itself. |

### Why keep both `get_note` and `note://{id}`?

They return the same note, but different people start them. If a rep already knows which note matters, they attach the resource. If someone asks "what did Ali want?", the model has to find the note, so it needs the tool. The tool is also the path that works in apps that don't show resources. Both use the same `readNote()` function, so the data can't differ.

### Should anything move?

Nothing should move in this step. Suggestions for later:

1. **Move the summary procedure to a skill in step 10.** Then the model can also use it when a user simply asks for a summary. The prompt can stay as a shortcut for managers.
2. **Don't remove `get_note` or `list_notes` as duplicates.** `summarize_notes` depends on them, and so do apps without resource support.
3. **A time period for `summarize_notes` (done, an improvement rather than a move).** Stockroom asked for a summary of *the week's* notes, so the prompt now has an optional `days` argument: 7 covers the past week, and leaving it empty covers every note.
