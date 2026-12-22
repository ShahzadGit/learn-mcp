import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [cloudflareTest({ config: true })],
	// 30 s rather than Vitest's default 5 s: starting the Workers runtime and the KV simulator
	// can take several seconds on this machine, which made the first test flaky. The limit is
	// about time only; every result is still checked.
	test: { testTimeout: 30_000 },
});
