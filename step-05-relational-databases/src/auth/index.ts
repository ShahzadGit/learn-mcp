import { env } from "cloudflare:workers";
import { createAuth } from "./config.ts";

/** The Worker's one auth instance, built from its own bindings and secrets. */
export const auth = createAuth({
	db: env.AUTH_DB,
	baseURL: env.BETTER_AUTH_URL,
	secret: env.BETTER_AUTH_SECRET,
	allowedEmails: env.ALLOWED_EMAILS,
});
