import { exports } from "cloudflare:workers";

/** Loads the Worker before the first test, so its slow start isn't counted as part of a test. */
export async function warmUp(): Promise<void> {
	await (await exports.default.fetch(new Request("http://localhost/warm-up"))).text();
}
