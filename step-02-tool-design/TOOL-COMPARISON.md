# Bad tool vs good tool: `remove` vs `delete_note`

The model never reads our code. It chooses and calls a tool only from what `tools/list` gives it: the name, the description, the input schema and the annotations. So two tools that do the same job (delete a note from KV) can behave very differently in a chat.

- Bad: [`src/bad-examples/remove.ts`](src/bad-examples/remove.ts), never registered on the server
- Good: [`src/tools/delete-note.ts`](src/tools/delete-note.ts)
- Proof: [`test/bad-vs-good.test.ts`](test/bad-vs-good.test.ts) runs both and checks every claim below

## What the model sees

**Bad**, from `tools/list` (only the standard `$schema` line is left out). This is all the model gets:

```json
{
  "name": "remove",
  "inputSchema": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] }
}
```

**Good**, from `tools/list` (trimmed):

```json
{
  "name": "delete_note",
  "title": "Delete an account note",
  "description": "Permanently deletes one account note by its ID. Use this only when the user asks to delete or remove a particular note. It can't be undone. If you don't have the note's ID, call list_notes first.",
  "inputSchema": {
    "properties": {
      "id": {
        "type": "string",
        "pattern": "^n\\d{13}[a-z0-9]{6}$",
        "description": "The note's ID, exactly as list_notes or create_note returned it, for example \"n8264712345678ab12cd\"."
      }
    }
  },
  "outputSchema": { "properties": { "deleted": { "properties": { "id": {}, "title": {} } } } },
  "annotations": { "readOnlyHint": false, "destructiveHint": true, "idempotentHint": true, "openWorldHint": false }
}
```

## Side by side

| | Bad `remove` | Good `delete_note` |
| --- | --- | --- |
| Name | `remove`: of what? | `delete_note`: the action and the thing |
| Description | none | What it does, when to use it, that it's permanent, what to do first |
| Input | any string, even `""` | the exact ID format, explained |
| Annotations | none | `destructiveHint: true`, and the rest set |
| Wrong ID | `"ok"` (nothing was deleted) | an error saying nothing was deleted, and to call `list_notes` |
| Success | `"ok"` | `Deleted note "Visit Lahore Mart" (ID …)` plus `structuredContent` |
| Unexpected failure | the raw KV message reaches the chat | a safe "try again in a moment"; details go to the logs |

## Why the good version gets called correctly more often

**1. It gets found.** Claude.ai loads a connector's tools on demand by searching them for the user's words. "Delete my note about Karachi Foods" contains *delete* and *note*, so it matches `delete_note`. It doesn't match `remove`, which has no noun and no description to search. A tool that is never found is never called, however well it works.

**2. It gets chosen for the right reason, and only then.** With no description, the model has to guess from one word. Does `remove` delete a note? A tag? Text inside a note? Does it undo something? The good description answers that, and also says *when not to* act ("only when the user asks to delete … a particular note"). That stops a model from deleting as a side effect of tidying up.

**3. Wrong calls fail early and say how to fix them.** The bad schema lets any string through, so a mistake (an empty ID, a title pasted as the ID) reaches KV and "succeeds". The good schema states the ID format in the `pattern`, and gives an example in the description. The model can see what a valid call looks like before it makes one, and a bad call is refused with a message naming `list_notes`.

**4. The result tells the truth.** KV's `delete()` succeeds even for a key that doesn't exist, so `remove` says `"ok"` when nothing happened, and the model then tells the user their note is gone. The good tool checks first, then confirms *which* note went, in text for the model and in `structuredContent` for code. The model can repeat the title back to the user ("I deleted *Visit Lahore Mart*").

**And the host can protect the user.** With no annotations, the host has to assume the worst about every call, so it can't tell this tool apart from any harmless one. `destructiveHint: true` is a clear signal to ask before running it. This one doesn't change which tool the model picks, but it is the difference between a mistake that happens and one the user catches.

## Read more

- [17.2 How does the model pick the right tool?](https://agentfactory.panaversity.org/building-ai-workers/connectors-and-mcp/a-tool-is-its-description/)
- [17.3 What should a tool say when it fails?](https://agentfactory.panaversity.org/building-ai-workers/connectors-and-mcp/errors-that-say-what-to-do-next/)
