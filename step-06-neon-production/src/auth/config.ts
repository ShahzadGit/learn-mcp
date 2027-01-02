import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { jwt, organization } from "better-auth/plugins";
import { createClientMetadataFetcher } from "./fetch-client-metadata.ts";
import { createPersonalCompany, listMemberships } from "./membership.ts";

/** Where the chosen company sits inside the signed token. Custom claims are named like a URL so they can't clash. */
export const ORG_CLAIM = "https://stockroom.example/org_id";

/** The one permission an app can ask for. offline_access lets it stay connected without signing in again. */
export const SALES_SCOPE = "sales:read";
const SCOPES = [SALES_SCOPE, "offline_access"];

export type AuthDeps = {
	db: D1Database;
	/** This server's own address, for example https://learn-mcp-step-06.example.workers.dev */
	baseURL: string;
	secret: string;
	/** Comma-separated emails that may create an account. Empty means nobody. */
	allowedEmails: string;
};

/** The address of the thing being protected. Tokens are issued for exactly this URL. */
export const mcpResource = (baseURL: string) => new URL("/mcp", baseURL).href;

// Takes what it needs as arguments instead of importing the Worker's env, so the migration
// generator (which runs outside Cloudflare) and the tests can use the same settings.
export function createAuth({ db, baseURL, secret, allowedEmails }: AuthDeps) {
	const allowed = new Set(allowedEmails.split(",").map((email) => email.trim().toLowerCase()).filter(Boolean));

	return betterAuth({
		appName: "Stockroom Sales",
		baseURL,
		secret, // protects cookies and the stored signing keys
		database: db,

		emailAndPassword: { enabled: true, minPasswordLength: 12 },

		// jwt() would also hand the BROWSER a token signed with the same key as access tokens.
		// Nothing here needs it, so it is off (with disableSettingJwtHeader below).
		disabledPaths: ["/token"],

		// Slows down password guessing. Counted in D1, because each running copy of a Worker has its own memory.
		rateLimit: { enabled: true, storage: "database" },
		// Cloudflare sets this header itself, so a caller can't fake it to dodge the limit.
		advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },

		onAPIError: { errorURL: "/auth-error" },

		databaseHooks: {
			user: {
				create: {
					before: async (user) => {
						if (!allowed.has(user.email.toLowerCase())) {
							throw new APIError("FORBIDDEN", { message: "This email isn't on the sign-up list." });
						}
					},
				},
			},
			session: {
				create: {
					// Nobody is ever signed in without a company: the first sign-in makes a personal one.
					before: async (session) => {
						const [first] = await listMemberships(db, session.userId);
						const { orgId } = first ?? (await createPersonalCompany(db, session.userId));
						return { data: { ...session, activeOrganizationId: orgId } };
					},
				},
			},
		},

		plugins: [
			// Companies, members, roles and invitations. People join by invitation; only our hook creates companies.
			organization({ allowUserToCreateOrganization: false, creatorRole: "admin" }),

			// Signs access tokens, and publishes the public key that checks them.
			jwt({ disableSettingJwtHeader: true }),

			// The OAuth server: sign-in, consent, tokens and the discovery documents.
			mcp({
				resource: mcpResource(baseURL),
				loginPage: "/sign-in",
				consentPage: "/consent",
				scopes: SCOPES,
				// Only sign-in by a person, and renewing that sign-in. The default also lets a program get a token
				// with no person behind it (client_credentials), and everything here is for a person in a company.
				grantTypes: ["authorization_code", "refresh_token"],
				accessTokenExpiresIn: 60 * 60, // one hour, then the app refreshes it

				// After sign-in and before consent: which company is this connection for?
				postLogin: {
					page: "/select-company",
					shouldRedirect: async ({ user, session, isContinuation }) => {
						const memberships = await listMemberships(db, user.id);
						if (!memberships.some((m) => m.orgId === session.activeOrganizationId)) return true;
						return !isContinuation && memberships.length > 1;
					},
					consentReferenceId: ({ session }) => {
						const orgId = session.activeOrganizationId;
						if (typeof orgId !== "string" || !orgId) {
							throw new APIError("FORBIDDEN", { message: "Choose a company first." });
						}
						return orgId;
					},
				},
				// Runs for every new token, refreshes included. Someone removed from the company gets no more.
				// The role is left out on purpose: it can change, so each request looks it up instead.
				customAccessTokenClaims: async ({ user, referenceId }) => {
					const memberships = user ? await listMemberships(db, user.id) : [];
					if (!referenceId || !memberships.some((m) => m.orgId === referenceId)) {
						throw new APIError("FORBIDDEN", { message: "You are no longer a member of this company." });
					}
					return { [ORG_CLAIM]: referenceId };
				},

				// Dynamic Client Registration: the older fallback. Anyone can register an app this way,
				// but an app can do nothing until a person signs in and agrees.
				allowDynamicClientRegistration: true,
				allowUnauthenticatedClientRegistration: true,
				clientRegistrationDefaultScopes: SCOPES,
				clientRegistrationDefaultApplicationType: "infer",
			}),

			// The preferred way: an app's ID is the URL of a public document that describes it.
			cimd({
				fetchClientMetadataResource: createClientMetadataFetcher(),
				metadataProfile: "mcp-2026-07-28",
			}),
		],
	});
}

export type Auth = ReturnType<typeof createAuth>;
