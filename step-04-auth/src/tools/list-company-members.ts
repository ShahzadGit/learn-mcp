import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Caller } from "../auth/caller.ts";
import { listCompanyMembers } from "../auth/membership.ts";
import { toolError, withErrorHandling } from "./errors.ts";

// There is no company input on purpose: it is always the company in the caller's verified token.
const ListCompanyMembersInput = z.object({
	limit: z
		.number()
		.int("limit must be a whole number from 1 to 100.")
		.min(1, "limit must be a whole number from 1 to 100.")
		.max(100, "limit must be a whole number from 1 to 100.")
		.default(50)
		.describe("How many people to return, from 1 to 100. Defaults to 50."),
	cursor: z
		.string()
		.min(1)
		.max(320)
		.optional()
		.describe("The nextCursor from a previous list_company_members result, to get the next page. Leave it out for the first page."),
});

const ListCompanyMembersOutput = z.object({
	members: z
		.array(
			z.object({
				name: z.string(),
				email: z.string(),
				role: z.string().describe("What they may do in the company: admin or member."),
				joinedAt: z.string().describe("When they joined the company, as an ISO 8601 timestamp."),
			}),
		)
		.describe("This page of people in the company, in email order."),
	nextCursor: z.string().nullable().describe("Pass this as cursor to get the next page; null when there are no more people."),
});

export function registerListCompanyMembers(server: McpServer, caller: Caller): void {
	server.registerTool(
		"list_company_members",
		{
			title: "List company members",
			description:
				"Lists the people in the signed-in user's own company, with their name, email, role and joining date. Only company admins can use it; anyone else gets a 403 Forbidden error. Use this when an admin asks who is in their company or who has which role. It never shows anyone's notes, and can't look at another company.",
			inputSchema: ListCompanyMembersInput,
			outputSchema: ListCompanyMembersOutput,
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
		},
		withErrorHandling("list_company_members", async ({ limit, cursor }) => {
			// The role was read from the member table for this very request (see auth/protect.ts).
			if (caller.role !== "admin") {
				return toolError(
					"403 Forbidden: only company admins can list the company's members, and this user's role is member. Trying again won't help. Tell the user to ask one of their company's admins.",
				);
			}
			// Ask for one extra, to know whether there is another page.
			const found = await listCompanyMembers(env.AUTH_DB, caller.orgId, limit + 1, cursor);
			const members = found.slice(0, limit);
			const nextCursor = found.length > limit ? members.at(-1)!.email : null;

			const lines = members.map((m) => `- ${m.name} | ${m.email} | ${m.role} | joined ${m.joinedAt}`);
			const more = nextCursor ? `\nMore people exist: call list_company_members again with cursor "${nextCursor}".` : "";
			const text = members.length ? `${members.length} member(s):\n${lines.join("\n")}${more}` : "There are no more members.";
			return { content: [{ type: "text", text }], structuredContent: { members, nextCursor } };
		}),
	);
}
