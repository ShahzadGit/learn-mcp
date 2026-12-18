import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const GetTimeInput = z.object({
	timezone: z
		.string()
		.trim()
		.min(1)
		.max(64)
		.optional()
		.describe(
			"An IANA timezone name, for example \"Asia/Karachi\", \"Europe/London\" or \"America/New_York\". Leave it out for UTC.",
		),
});

const GetTimeOutput = z.object({
	timezone: z.string().describe("The IANA timezone the time is shown in."),
	localTime: z.string().describe("The current date and time in that timezone, in readable form."),
	utcIso: z.string().describe("The same moment in UTC, as an ISO 8601 timestamp."),
});

export function registerGetTime(server: McpServer): void {
	server.registerTool(
		"get_time",
		{
			title: "Get the current time",
			description:
				"Returns the current date and time, in UTC or in a given IANA timezone. Use this when the user asks what time or date it is, here or in a city or country; turn a place into its IANA timezone (Lahore → Asia/Karachi) before calling.",
			inputSchema: GetTimeInput,
			outputSchema: GetTimeOutput,
			annotations: {
				readOnlyHint: true,
				openWorldHint: false,
			},
		},
		async ({ timezone = "UTC" }) => {
			const now = new Date();

			let localTime: string;
			try {
				// Intl throws a RangeError for a name that isn't a real IANA timezone.
				localTime = new Intl.DateTimeFormat("en-GB", {
					dateStyle: "full",
					timeStyle: "long",
					timeZone: timezone,
				}).format(now);
			} catch {
				// A clear, recoverable error: the model can fix the input and try again.
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `"${timezone}" is not a valid IANA timezone. Use a name like "Asia/Karachi" or "Europe/London", or leave timezone out for UTC.`,
						},
					],
				};
			}

			const output = { timezone, localTime, utcIso: now.toISOString() };
			return {
				content: [{ type: "text", text: `It is ${localTime} (${timezone}).` }],
				structuredContent: output,
			};
		},
	);
}
