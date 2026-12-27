/** HTML that is already safe to send. Only html`` makes one. */
class SafeHtml {
	constructor(readonly text: string) {}
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const render = (value: unknown): string => {
	if (value instanceof SafeHtml) return value.text;
	if (Array.isArray(value)) return value.map(render).join("");
	return String(value ?? "").replace(/[&<>"']/g, (char) => ESCAPES[char]!);
};

/**
 * Builds HTML and escapes every ${value} by itself, so nobody has to remember to. An app chooses
 * its own name, and a name like <script>... must show up as text, never run.
 */
export function html(strings: TemplateStringsArray, ...values: unknown[]): SafeHtml {
	return new SafeHtml(strings.reduce((out, part, i) => out + render(values[i - 1]) + part));
}

const STYLE = `
:root{color-scheme:light dark;font:16px/1.5 system-ui,sans-serif}
main{max-width:26rem;margin:10vh auto;padding:0 1.25rem}
h1{font-size:1.5rem} form{margin:1rem 0} label{display:block;margin:.75rem 0}
input{display:block;width:100%;box-sizing:border-box;padding:.6rem;font:inherit}
button{padding:.6rem 1rem;font:inherit;cursor:pointer;margin:0 .5rem .5rem 0}
dt{font-weight:600;margin-top:.75rem} dd{margin:0;overflow-wrap:anywhere}
#message{color:#c62828} @media(prefers-color-scheme:dark){#message{color:#ff8a80}}`;

// The only script on these pages. It sends a form to Better Auth as JSON, then goes where the
// reply says. oauth_query is the signed query Better Auth put in this page's address: sending it
// back is what lets the connection to Claude or ChatGPT carry on after each page.
const SCRIPT = `
const query = location.search.slice(1);
const oauth_query = new URLSearchParams(query).has("sig") ? query : undefined;
const message = document.getElementById("message");
async function post(path, body) {
	const response = await fetch("/api/auth" + path, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
	const data = await response.json().catch(() => ({}));
	if (response.status === 429) throw new Error("Too many tries. Wait a minute, then try again.");
	if (!response.ok) throw new Error(data.message || data.error_description || "Something went wrong. Please try again.");
	return data;
}
const actions = {
	"sign-in": (fields) => post("/sign-in/email", { ...fields, oauth_query }),
	"sign-up": (fields) => post("/sign-up/email", { ...fields, oauth_query }),
	company: async (fields, choice) => {
		await post("/organization/set-active", { organizationId: choice });
		return post("/oauth2/continue", { postLogin: true, oauth_query });
	},
	consent: (fields, choice) => post("/oauth2/consent", { accept: choice === "allow", oauth_query }),
	switch: async () => {
		await post("/sign-out", {});
		return { url: "/sign-in" + location.search };
	},
};
document.addEventListener("submit", async (event) => {
	event.preventDefault();
	const form = event.target;
	const buttons = document.querySelectorAll("button");
	buttons.forEach((button) => (button.disabled = true));
	message.textContent = "";
	try {
		const data = await actions[form.dataset.action](Object.fromEntries(new FormData(form)), event.submitter?.value);
		if (data.url) return location.assign(data.url);
		message.textContent = "You're signed in. To ask about your sales, add this server in Claude or ChatGPT.";
	} catch (error) {
		message.textContent = error.message;
	}
	buttons.forEach((button) => (button.disabled = false));
});`;

export function page(title: string, body: SafeHtml, status = 200): Response {
	// A new random value for each page. The browser runs only the script that carries it.
	const nonce = crypto.randomUUID();
	const document = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${render(title)}</title><style nonce="${nonce}">${STYLE}</style></head><body><main><h1>${render(title)}</h1>${body.text}<p id="message" role="alert"></p></main><script nonce="${nonce}">${SCRIPT}</script></body></html>`;
	return new Response(document, {
		status,
		headers: {
			"Content-Type": "text/html; charset=utf-8",
			// frame-ancestors 'none': no other site can hide our Allow button inside its own page.
			"Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
			"X-Content-Type-Options": "nosniff",
			"Referrer-Policy": "same-origin",
			"Cache-Control": "no-store",
		},
	});
}
