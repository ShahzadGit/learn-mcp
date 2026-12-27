# Check of step-05-relational-databases before commit

Checked on 2026-12-27 with the work-checker skill. Pass and fail come from the code's report, [`step-check.md`](step-check.md) (no AI in it, saved unedited). The leads in part 2 are Claude's reading: check each quote yourself before you act on it.

**Where it ran:** the project folder on Windows, with `--run --live`. The checker's self-test did not fully pass on this computer, so treat its report with care.

## 1. What the code found

18 exceptions, in groups:

- [ ] **"no `Hours:` line with numbers", "no `Practice:` line", and three empty reflection lines.** Real: these parts of `NOTES.md` are blank. `Route:` is blank too, though the report says yes.
- [ ] **"no package-lock.json committed: pin versions".** Likely because nothing in this step is committed yet; the file is there.
- [ ] **Six "Secrets" lines.** Four are in `.dev.vars` and `.env.step-05`, which git ignores and has never committed. Two are a made-up address in a test: "postgresql://u:p%40ss@ep-a-b-1-pooler.eu.aws.neon.tech" (`test/node/migrate.test.ts`, line 82).
- [ ] **"cloudflare.config.ts still sets nodejs_compat".** Looks like a false alarm: it is a comment, "No nodejs_compat flag:" (`cloudflare.config.ts`, line 13).
- [ ] **"a schema has an ID field that may let the caller choose the company or user".** Looks like a false alarm: `src/auth/caller.ts` line 8 describes the verified caller, not a tool's input.
- [ ] **"`npm typecheck` exited with code 127" and the same for `npm test`.** The checker couldn't start npm on Windows ("[WinError 2]"). Run directly afterwards: the typecheck exited 0, and 119 tests passed.
- [ ] **"it answered HTTP 403, not 401" and no `resource_metadata`.** Likely Cloudflare refusing the checker's own client ("error code: 1010"). The same call from curl got 401 with `resource_metadata`.

## 2. Claude's review: leads to check yourself

- [ ] **Fork synced.** Evidence missing: the bootcamp's newest commit on `main` isn't in this clone.
- [ ] **Code in the step folder and pushed.** Evidence missing: nothing in the step is committed yet.
- [ ] **No secrets committed.** Evidence found: git ignores both secret files, and neither is in its history.
- [ ] **Deployed, and `/mcp` works.** Evidence found: 401 without a token, and the deploy succeeded.
- [ ] **Migrations run on a fresh Neon branch.** Evidence found: `step-05` had no tables before, and all four are recorded there. They ran in two goes, because the first command was stopped after `002`.
- [ ] **1NF, 2NF and 3NF walkthrough and ER diagram.** Evidence found in `NOTES.md`, "From spreadsheet to third normal form". Claude wrote it, as the step's prompt asks: make sure you can explain it.
- [ ] **Works in Claude.** Can't tell from the files: the screenshot shows an answer from before the data was loaded.
- [ ] **Works in ChatGPT.** Evidence missing: `chatgpt.png` is a copy of `claude.png`.
- [ ] **Screenshots.** Evidence missing: both files are the same image, of Claude, saying "it found no sales data for your company in either".
- [ ] **NOTES.md starts with the live URL.** Evidence found: line 1.
- [ ] **Reflection.** Evidence missing: three empty lines.
- [ ] **Tag and form.** Not done yet; they come after the commit.

Other leads:

- [ ] **Who can sign up.** The live `ALLOWED_EMAILS` held two example.com addresses when it was deployed, and nothing verifies an email. Check: has it been changed since?
- [ ] **One layer of tenant protection.** Isolation rests on every query having "org_id = $1" (`src/sales/questions.ts`). The database doesn't enforce it until step 6.

## 3. Not checked

The tools behind sign-in, ChatGPT, and the current values of the deployed secrets.

## 4. Your decisions

- [ ] Whether to keep the newest city when a customer has two (`NOTES.md`, "My decisions").
- [ ] Whether to commit the two checker reports.
