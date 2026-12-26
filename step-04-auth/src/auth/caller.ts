import type { AuthInfo } from "@modelcontextprotocol/server";
import { z } from "zod";

// No ":" allowed in an ID: it separates the parts of a storage key, so one inside an ID could blur whose key it is.
const Id = z.string().regex(/^[A-Za-z0-9_-]+$/);

/** Who is making this request. Built only from the verified token and the member table, never from tool input. */
const Caller = z.object({
	userId: Id,
	orgId: Id,
	role: z.enum(["admin", "member"]),
});
export type Caller = z.infer<typeof Caller>;

/** Every storage key that belongs to one person in one company starts with this. */
export const userPrefix = ({ orgId, userId }: Caller) => `org:${orgId}:user:${userId}:`;

/**
 * Reads the caller that protect.ts attached to this request. It throws if there isn't one, so a
 * request that somehow skipped the token check gets an error, never someone's notes.
 */
export function callerFrom(authInfo: AuthInfo | undefined): Caller {
	return Caller.parse(authInfo?.extra?.caller);
}
