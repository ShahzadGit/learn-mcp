import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Caller } from "../auth/caller.ts";
import { withSalesDb } from "../db/client.ts";
import { QUESTION_NAMES, QUESTIONS } from "../sales/questions.ts";
import { toolError, withErrorHandling } from "./errors.ts";

// No company input and no SQL input, on purpose: the company comes from the token, and the SQL from us.
const Input = z.object({
	question: z
		.enum(QUESTION_NAMES)
		.describe(`Which question to answer. ${QUESTION_NAMES.map((name) => `${name}: ${QUESTIONS[name].answers}.`).join(" ")}`),
	from: z.iso.date("from must be a date like 2026-11-01.").optional().describe("First day to include, as YYYY-MM-DD. Leave it out to start at the first sale."),
	to: z.iso.date("to must be a date like 2026-11-30.").optional().describe("Last day to include, as YYYY-MM-DD. Leave it out to go up to the newest sale."),
	limit: z
		.number()
		.int("limit must be a whole number from 1 to 50.")
		.min(1, "limit must be a whole number from 1 to 50.")
		.max(50, "limit must be a whole number from 1 to 50.")
		.default(12)
		.describe("The most rows to return, from 1 to 50. Defaults to 12."),
});

const Row = z.record(z.string(), z.union([z.string(), z.number(), z.null()]));
const Output = z.object({
	question: z.enum(QUESTION_NAMES),
	from: z.string().nullable().describe("The first day asked for, or null for no limit."),
	to: z.string().nullable().describe("The last day asked for, or null for no limit."),
	currency: z.literal("PKR").describe("All money amounts are in Pakistani rupees."),
	rows: z.array(Row).describe("The answer, best or newest first. Each question has its own columns."),
	hasMore: z.boolean().describe("True when more rows exist than limit allowed."),
});

export function registerAnswerBusinessQuestion(server: McpServer, { orgId }: Caller): void {
	server.registerTool(
		"answer_business_question",
		{
			title: "Answer a sales question",
			description:
				"Answers one of ten named questions about the sales of the signed-in user's own company: revenue, products, customers, cities, categories, orders and prices. Use this whenever the user asks about their sales figures, such as who bought the most last month. Pick the closest question, and turn words like 'last month' into from and to dates. Figures are exact, so don't estimate or recalculate them. If none of the ten fits, say so rather than guessing. For how the data is organised, use describe_schema.",
			inputSchema: Input,
			outputSchema: Output,
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
		},
		withErrorHandling("answer_business_question", async ({ question, from, to, limit }: z.infer<typeof Input>) => {
			if (from && to && from > to) return toolError(`from (${from}) is after to (${to}). Swap them and try again.`);

			return withSalesDb(async (db) => {
				// One row extra, to know whether there are more.
				const { rows: found } = await db.query(QUESTIONS[question].sql, [orgId, from ?? null, to ?? null, limit + 1]);
				const rows = z.array(Row).parse(found.slice(0, limit));
				const hasMore = found.length > limit;
				const structuredContent: z.infer<typeof Output> = { question, from: from ?? null, to: to ?? null, currency: "PKR", rows, hasMore };

				let text: string;
				if (rows[0]) {
					const lines = [Object.keys(rows[0]), ...rows.map(Object.values)].map((cells) => cells.join(" | "));
					text = `${question} (money in PKR):\n${lines.join("\n")}${hasMore ? "\nMore rows exist: raise limit to see them." : ""}`;
				} else {
					// Tell "nothing in those dates" apart from "no sales at all", so the model knows what to try next.
					const { rows: [range] } = await db.query(
						"SELECT min(order_date)::text AS first, max(order_date)::text AS last FROM orders WHERE org_id = $1", [orgId],
					);
					text = range.first
						? `Nothing matches ${question} for those dates. This company's sales run from ${range.first} to ${range.last}.`
						: "This company has no sales data yet.";
				}
				return { content: [{ type: "text" as const, text }], structuredContent };
			});
		}),
	);
}
