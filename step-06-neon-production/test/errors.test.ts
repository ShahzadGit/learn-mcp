import { describe, expect, it } from "vite-plus/test";
import { withErrorHandling } from "../src/tools/errors.ts";

describe("withErrorHandling", () => {
	it("turns an unexpected failure into a safe, recoverable error", async () => {
		// A handler that fails the way a database outage might, with internal details in the message.
		const failing = withErrorHandling("describe_schema", async () => {
			throw new Error("connection failed: 503 at internal-host-7 (account a1b2c3)");
		});

		const result = await failing();
		const text = result.content.map((c) => ("text" in c ? c.text : "")).join("\n");

		expect(result.isError).toBe(true);
		expect(text).toContain("Try again in a moment"); // tells the model to retry, not to change its input
		expect(text).not.toContain("internal-host-7"); // internal details stay in the logs, out of the chat
		expect(text).not.toContain("a1b2c3");
	});

	it("passes a normal result through unchanged", async () => {
		const ok = withErrorHandling("describe_schema", async () => ({ content: [{ type: "text" as const, text: "fine" }] }));
		expect(await ok()).toEqual({ content: [{ type: "text", text: "fine" }] });
	});
});
