import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

// This server's own address: sign-in links and tokens are made for exactly this URL.
// "development" is the mode cf dev runs in. Anything else, such as a deploy, gets the real address.
const DEPLOYED_URL = "https://learn-mcp-step-06.shahzad-btm.workers.dev";
const LOCAL_URL = "http://localhost:5173";

export default defineConfig(({ mode }) => ({
	worker: {
		// Each step deploys as its own Worker, so earlier steps stay live while they are graded.
		name: "learn-mcp-step-06",
		// The newest date the installed Workers runtime supports (created 2027-01-01). No nodejs_compat flag:
		// Node.js compatibility is on by default for dates from 2026-08-04.
		compatibilityDate: "2026-12-24",
		entrypoint,
		env: {
			// Sign-in data only (users, companies, sessions, OAuth clients), kept by Better Auth.
			// The ID is not a secret. cf dev and the tests use a local copy, never this database.
			AUTH_DB: bindings.d1({ name: "learn-mcp-step-06-auth", id: "7ce8729a-afcb-450d-80fb-5a528aea8abe" }),
			BETTER_AUTH_URL: bindings.text(mode === "development" ? LOCAL_URL : DEPLOYED_URL),
			// Secrets: only the names are here. Values live in .dev.vars and in Cloudflare.
			BETTER_AUTH_SECRET: bindings.secret(),
			ALLOWED_EMAILS: bindings.secret(),
			// The Neon connection string: sales data only. It contains a password.
			DATABASE_URL: bindings.secret(),
		},
	},
}));
