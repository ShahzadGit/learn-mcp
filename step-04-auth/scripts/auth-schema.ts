import { DatabaseSync } from "node:sqlite";
import { createAuth } from "../src/auth/config.ts";

// Used only by `npm run auth:generate`, never by the Worker. The generator compares our settings
// with a database and writes the missing tables as SQL. It can't reach D1 from here, so it gets an
// empty in-memory SQLite database (D1 is SQLite too). Nothing below is a real secret.
export const auth = createAuth({
	db: new DatabaseSync(":memory:") as unknown as D1Database,
	baseURL: "http://localhost:5173",
	secret: "only-for-generating-the-schema-never-used-to-sign-anything",
	allowedEmails: "",
});
