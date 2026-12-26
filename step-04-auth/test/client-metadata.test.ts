import { describe, expect, it } from "vite-plus/test";
import { createClientMetadataFetcher } from "../src/auth/fetch-client-metadata.ts";

const URL_OK = "https://app.example.com/client.json";
const answering = (status: number) => createClientMetadataFetcher(async () => new Response(null, { status }));

describe("client metadata fetcher", () => {
	it.each([301, 302, 303, 307, 308])("refuses a %i redirect", async (status) => {
		await expect(answering(status)(URL_OK)).rejects.toThrow("redirect");
	});

	it.each([200, 304])("lets %i through", async (status) => {
		expect((await answering(status)(URL_OK)).status).toBe(status);
	});

	it("passes on If-None-Match, which is how a 304 is asked for", async () => {
		let etag: string | null = null;
		await createClientMetadataFetcher(async (input) => {
			etag = (input as Request).headers.get("If-None-Match");
			return new Response(null, { status: 304 });
		})(URL_OK, { headers: { "If-None-Match": '"v1"' } });
		expect(etag).toBe('"v1"');
	});

	it("tells fetch not to follow redirects by itself", async () => {
		let redirect: string | undefined;
		await createClientMetadataFetcher(async (_input, init) => {
			redirect = init?.redirect;
			return new Response();
		})(URL_OK);
		expect(redirect).toBe("manual");
	});

	it.each(["http://app.example.com/c.json", "https://127.0.0.1/c.json", "https://[::1]/c.json", "https://localhost/c.json", "https://app.localhost/c.json", "https://db.internal/c.json", "https://nas.local/c.json", "https://u:p@app.example.com/c.json"])(
		"never fetches %s",
		async (url) => {
			let called = false;
			const fetcher = createClientMetadataFetcher(async () => {
				called = true;
				return new Response();
			});
			await expect(fetcher(url)).rejects.toThrow();
			expect(called).toBe(false);
		},
	);
});
