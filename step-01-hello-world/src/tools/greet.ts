import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// One Zod schema gives us three things: the TypeScript type, the runtime check
// on what the client sends, and the JSON Schema the model reads.
const GreetInput = z.object({
	name: z
		.string()
		.trim()
		.min(1)
		.max(100)
		.describe("The name of the person to greet, for example \"Ayesha\"."),
});

const GreetOutput = z.object({
	greeting: z.string().describe("The greeting text."),
});

export function registerGreet(server: McpServer): void {
	server.registerTool(
		"greet",
		{
			title: "Greet someone",
			// The description is a prompt for the model: say what it does and when to use it.
			description:
				"Greets a person by name with a short, friendly message. Use this when the user asks you to say hello to, welcome or greet someone. Not for questions about the time.",
			inputSchema: GreetInput,
			outputSchema: GreetOutput,
			annotations: {
				readOnlyHint: true, // changes nothing anywhere
				openWorldHint: false, // talks to no outside system
			},
		},
		async ({ name }) => {
			const output = { greeting: `Hello, ${name}! Welcome to Stockroom's MCP server.` };
			return {
				// A short text summary for the model, plus structured data that matches outputSchema.
				content: [{ type: "text", text: output.greeting }],
				structuredContent: output,
			};
		},
	);
}
