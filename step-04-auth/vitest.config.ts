import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [
		cloudflareTest({
			config: true,
			// Fixed test values, so the tests never depend on your own .dev.vars.
			miniflare: {
				bindings: {
					BETTER_AUTH_URL: "http://localhost:5173",
					BETTER_AUTH_SECRET: "test-only-9f2kQ7vLx3Zr8TnWb5Yc1Hd6",
					ALLOWED_EMAILS: "Ali@example.com, sara@example.com",
				},
			},
		}),
	],
	// 30 s rather than Vitest's default 5 s: starting the Workers runtime and the KV simulator
	// can take several seconds on this machine, which made the first test flaky. The limit is
	// about time only; every result is still checked.
	test: { testTimeout: 30_000, hookTimeout: 90_000 },
});
