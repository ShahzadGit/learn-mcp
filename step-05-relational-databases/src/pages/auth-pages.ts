import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import type { Auth } from "../auth/config.ts";
import { html, page } from "./html.ts";

// What each permission means, in words a person can decide on.
const SCOPE_TEXT: Record<string, string> = {
	"sales:read": "Read your company's sales and, if you are an admin, see who is in the company",
	offline_access: "Stay connected, so you don't have to sign in each time",
};

const problem = (text: string, status = 400) => page("Something went wrong", html`<p>${text}</p>`, status);
const EXPIRED = "This link has expired or was changed. Go back to your AI app and connect again.";

export function signInPage(): Response {
	return page(
		"Sign in to Stockroom Sales",
		html`<form data-action="sign-in">
				<label>Email <input name="email" type="email" autocomplete="username" required></label>
				<label>Password <input name="password" type="password" autocomplete="current-password" required></label>
				<button>Sign in</button>
			</form>
			<details><summary>New here? Create an account</summary>
				<form data-action="sign-up">
					<label>Name <input name="name" autocomplete="name" maxlength="100" required></label>
					<label>Email <input name="email" type="email" autocomplete="username" required></label>
					<label>Password, 12 characters or more <input name="password" type="password" autocomplete="new-password" minlength="12" required></label>
					<button>Create account</button>
				</form>
			</details>`,
	);
}

export async function selectCompanyPage(request: Request, auth: Auth): Promise<Response> {
	const session = await auth.api.getSession({ headers: request.headers });
	if (!session) return problem("Sign in first, then choose a company.", 401);
	const companies = await auth.api.listOrganizations({ headers: request.headers });
	return page(
		"Choose a company",
		html`<p>The app you are connecting will work in this company only.</p>
			<form data-action="company">${companies.map((c) => html`<button value="${c.id}">${c.name}</button>`)}</form>`,
	);
}

export async function consentPage(request: Request, auth: Auth): Promise<Response> {
	const query = await verifiedQuery(request, auth);
	if (!query) return problem(EXPIRED);
	const session = await auth.api.getSession({ headers: request.headers });
	if (!session) return problem("Sign in first, then connect again.", 401);

	const clientId = query.get("client_id") ?? "";
	const client = await auth.api.getOAuthClientPublic({ query: { client_id: clientId }, headers: request.headers }).catch(() => null);
	if (!client) return problem("We don't know this app, or it has been turned off.");
	const companies = await auth.api.listOrganizations({ headers: request.headers });
	const company = companies.find((c) => c.id === session.session.activeOrganizationId);

	return page(
		"Allow this app?",
		// The app chose its own name, so the page says "calls itself". The web addresses are what to check.
		html`<p>An app that calls itself <strong>${client.client_name ?? "(no name)"}</strong> wants to read your company's sales. Only allow it if you started this and recognise the address.</p>
			<dl>
				<dt>You will be sent back to</dt><dd>${hostOf(query.get("redirect_uri"))}</dd>
				${isThisComputer(query.get("redirect_uri")) ? html`<dd><strong>Careful:</strong> this address is a program on your own computer, and any program there can use it. Only allow this if you have just started connecting one yourself.</dd>` : ""}
				${clientId.startsWith("https://") ? html`<dt>The app is described at</dt><dd>${hostOf(clientId)}</dd>` : ""}
				<dt>It will be able to</dt>${(query.get("scope") ?? "").split(" ").filter(Boolean).map((scope) => html`<dd>${SCOPE_TEXT[scope] ?? scope}</dd>`)}
				<dt>Signed in as</dt><dd>${session.user.email}</dd>
				<dt>Company</dt><dd>${company?.name ?? "None"}</dd>
			</dl>
			<form data-action="consent"><button value="allow">Allow</button><button value="deny">Don't allow</button></form>
			<form data-action="switch"><button>Use another account</button></form>`,
	);
}

/** Better Auth sends people here when it can't safely send them back to the app. */
export function errorPage(request: Request): Response {
	const params = new URL(request.url).searchParams;
	return problem(`The app couldn't connect. Go back to it and try again. (Code: ${(params.get("error") ?? "unknown").slice(0, 60)})`);
}

/** The signed part of this page's address, or null if it was changed or has expired. */
async function verifiedQuery(request: Request, auth: Auth): Promise<URLSearchParams | null> {
	const params = new URL(request.url).searchParams;
	const signed = new Set(["sig", "ba_param", ...params.getAll("ba_param")]);
	const query = new URLSearchParams([...params].filter(([key]) => signed.has(key))).toString();
	const { secret } = await auth.$context;
	return (await verifyOAuthQueryParams(query, secret)) ? new URLSearchParams(query) : null;
}

/** Localhost addresses belong to whichever program is listening, so an app's address proves nothing there. */
function isThisComputer(address: string | null): boolean {
	const host = address ? URL.parse(address)?.hostname : undefined;
	return host === "localhost" || host === "[::1]" || /^127\./.test(host ?? "");
}

/** The host of a web address, or the whole value for app links such as com.example.app:/callback. */
function hostOf(address: string | null): string {
	if (!address) return "unknown";
	const url = URL.parse(address);
	return url && /^https?:$/.test(url.protocol) ? url.host : address;
}
