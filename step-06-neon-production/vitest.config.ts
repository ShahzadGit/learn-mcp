import { builtinModules } from "node:module";
import { createServer, type AddressInfo } from "node:net";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

// A free port for this run's own Postgres (test/postgres.ts), so two runs never collide.
// Kept in the environment, and only set once, because Vitest can load this file more than once per run.
process.env.TEST_DATABASE_URL ??= `postgresql://postgres@127.0.0.1:${await freePort()}/postgres`;

// 30 s rather than Vitest's default 5 s: starting the Workers runtime and the database
// can take several seconds on this machine, which made the first test flaky. The limit is
// about time only; every result is still checked.
const timeouts = { testTimeout: 30_000, hookTimeout: 90_000 };

export default defineConfig({
	test: {
		globalSetup: "./test/postgres.ts",
		projects: [
			{
				// The server's own code, inside the Workers runtime.
				plugins: [
					cloudflareTest({
						config: true,
						// Fixed test values, so the tests never depend on your own .dev.vars.
						miniflare: {
							bindings: {
								BETTER_AUTH_URL: "http://localhost:5173",
								BETTER_AUTH_SECRET: "test-only-9f2kQ7vLx3Zr8TnWb5Yc1Hd6",
								ALLOWED_EMAILS: "Ali@example.com, sara@example.com",
								DATABASE_URL: process.env.TEST_DATABASE_URL,
							},
						},
					}),
				],
				test: {
					name: "worker",
					include: ["test/*.test.ts"],
					// pg loads its own files in an older style that the test runtime can't follow, so Vite bundles
					// it first (Cloudflare's documented fix). Node's built-in modules, such as net, are left out of the
					// bundle because the runtime has its own. cf dev and cf deploy always bundle, so they don't need this.
					deps: {
						optimizer: {
							ssr: { enabled: true, include: ["pg"], rolldownOptions: { platform: "node", external: [/^node:/, ...builtinModules] } },
						},
					},
					...timeouts,
				},
			},
			{
				// The command-line scripts, which run in Node and read files.
				test: { name: "node", include: ["test/node/*.test.ts"], ...timeouts },
			},
		],
	},
});

function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const probe = createServer().once("error", reject).listen(0, "127.0.0.1", () => {
			const { port } = probe.address() as AddressInfo;
			probe.close(() => resolve(port));
		});
	});
}
