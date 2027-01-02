import type { AuthInfo } from "@modelcontextprotocol/server";
import { z } from "zod";

// Letters, digits, - and _ only, so an ID can never carry anything surprising into a query, a key or a log line.
const Id = z.string().regex(/^[A-Za-z0-9_-]+$/);

/** Who is making this request. Built only from the verified token and the member table, never from tool input. */
const Caller = z.object({
	userId: Id,
	orgId: Id,
	role: z.enum(["admin", "member"]),
});
export type Caller = z.infer<typeof Caller>;

/**
 * Reads the caller that protect.ts attached to this request. It throws if there isn't one, so a
 * request that somehow skipped the token check gets an error, never someone's data.
 */
export function callerFrom(authInfo: AuthInfo | undefined): Caller {
	return Caller.parse(authInfo?.extra?.caller);
}
