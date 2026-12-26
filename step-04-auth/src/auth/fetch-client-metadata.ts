type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

// 304 is in the 3xx range but is NOT a redirect: it means "your cached copy is still good".
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

// Endings that only mean something inside a private network or on one computer, never on the public internet.
const PRIVATE_NAMES = /\.(localhost|local|internal|lan|home\.arpa)$/i;

/**
 * Fetches the public document an AI app uses to describe itself (its Client ID Metadata Document).
 *
 * The URL comes from whoever is trying to connect, so a stranger chooses what our server fetches.
 * Better Auth's ready-made fetcher needs Node's network stack, so this is ours for Workers:
 * HTTPS only, real host names only, and never follow a redirect, because a redirect could send
 * us somewhere we did not check. Better Auth adds the time and size limits.
 *
 * Known limit: fetch() can't show or pin the IP address a name resolves to, as Better Auth asks.
 */
export function createClientMetadataFetcher(fetchImpl: Fetch = (input, init) => fetch(input, init)): Fetch {
	return async (input, init) => {
		const request = new Request(input, init);
		const url = new URL(request.url);
		if (url.protocol !== "https:") throw new TypeError("Client metadata must be served over HTTPS.");
		if (url.username || url.password) throw new TypeError("A client metadata URL can't contain credentials.");
		if (request.method !== "GET" && request.method !== "HEAD") throw new TypeError("Client metadata is only ever read.");
		// A public name ends in a dot and a letter-first label. This refuses IP addresses and names like "localhost".
		if (!/\.[a-z][a-z0-9-]*$/i.test(url.hostname) || PRIVATE_NAMES.test(url.hostname)) throw new TypeError("Client metadata needs a public host name.");

		const response = await fetchImpl(request, { redirect: "manual" });
		if (REDIRECTS.has(response.status)) throw new TypeError("Client metadata can't redirect.");
		return response;
	};
}
