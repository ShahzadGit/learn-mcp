import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { applyMigration } from "./auth-db.ts";
import { connect, type Connection } from "./connect.ts";
import { addMember } from "./tokens.ts";
import { warmUp } from "./warm-up.ts";

// Ali and Sara are colleagues. Omar works for another company.
let ali: Connection, sara: Connection;
beforeAll(async () => {
	await Promise.all([applyMigration(), warmUp()]);
	await addMember("ali", "karachi-foods", "member");
	await addMember("sara", "karachi-foods", "admin");
	await addMember("omar", "lahore-mart", "admin");
	[ali, sara] = await Promise.all([connect("ali", "karachi-foods"), connect("sara", "karachi-foods")]);
});

describe("list_company_members", () => {
	it("gives an admin the people in their own company only", async () => {
		const { structuredContent } = await sara.call("list_company_members");
		expect(structuredContent.members).toMatchObject([
			{ email: "ali@example.com", role: "member" },
			{ email: "sara@example.com", role: "admin" },
		]);
		expect(structuredContent.nextCursor).toBeNull();
	});

	it("goes through the list page by page", async () => {
		const first = (await sara.call("list_company_members", { limit: 1 })).structuredContent;
		expect(first.members.map((m: { email: string }) => m.email)).toEqual(["ali@example.com"]);
		const second = (await sara.call("list_company_members", { limit: 1, cursor: first.nextCursor })).structuredContent;
		expect(second).toMatchObject({ members: [{ email: "sara@example.com" }], nextCursor: null });
	});

	it("refuses a member with a clear 403, and gives away no names", async () => {
		const result = await ali.call("list_company_members");
		expect(result.isError).toBe(true);
		expect(result.content[0]!.text).toContain("403 Forbidden");
		expect(result.structuredContent).toBeUndefined();
		expect(JSON.stringify(result)).not.toContain("sara");
	});

	it("refuses an admin from the moment they are made a member, on the same token", async () => {
		await addMember("bilal", "karachi-foods", "admin");
		const bilal = await connect("bilal", "karachi-foods");
		expect((await bilal.call("list_company_members")).isError).toBeFalsy();
		await addMember("bilal", "karachi-foods", "member");
		expect((await bilal.call("list_company_members")).content[0]!.text).toContain("403 Forbidden");
		await env.AUTH_DB.prepare(`DELETE FROM "user" WHERE "id" = 'bilal'`).run();
	});
});
