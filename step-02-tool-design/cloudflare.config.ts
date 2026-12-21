import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		// Each step deploys as its own Worker, so earlier steps stay live while they are graded.
		name: "learn-mcp-step-02",
		// Today's date in UTC (a local date ahead of UTC is rejected). No nodejs_compat flag:
		// Node.js compatibility is on by default for dates from 2026-08-04.
		compatibilityDate: "2026-12-19",
		entrypoint,
		env: {
			// The notes live in Workers KV, which every copy of the Worker can read, never in memory.
			// The ID is not a secret. cf dev and the tests use a local simulated namespace instead.
			NOTES: bindings.kv({ id: "affc216298b044a2bf535a2cd803031d" }),
		},
	},
});
