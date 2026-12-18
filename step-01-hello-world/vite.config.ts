import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite-plus";

// Cloudflare's Vite plugin builds the Worker from cloudflare.config.ts (used by cf dev and cf deploy).
export default defineConfig({
	plugins: [cloudflare()],
	fmt: { useTabs: true }, // style for `npm run format`
});
