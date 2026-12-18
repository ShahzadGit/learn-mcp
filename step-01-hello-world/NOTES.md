# Step 01 notes: Hello World

**Live MCP URL:** https://learn-mcp-step-01.shahzad-btm.workers.dev/mcp

A minimal remote MCP server on Cloudflare Workers with two tools, `greet` and `get_time`,
served over Streamable HTTP at `/mcp` by Cloudflare's stateless `createMcpHandler` and MCP SDK v2.

## How it's built

- `src/index.ts`: the Worker entry. It creates the MCP handler **once**, sends `/mcp` to it and answers 404 for anything else.
- `src/server.ts`: the factory. It builds a **new** `McpServer` and registers the tools on **every** request, so no request data is ever shared.
- `src/tools/greet.ts` and `src/tools/get-time.ts`: one tool each, with a Zod 4 input and output schema, a description written for the model, and `readOnlyHint` annotations.
- `test/concurrency.test.ts`: 20 concurrent `greet` calls, each checked for its own name, plus a 404 check.

## How to run, test and deploy

Run these from inside `step-01-hello-world/`:

| What | Command | Notes |
| --- | --- | --- |
| Install | `npm install` | First time only. |
| Run locally | `npm run dev` | Serves `http://localhost:5173/mcp`. |
| Inspect | `npx @modelcontextprotocol/inspector` | Transport **Streamable HTTP**, URL `http://localhost:5173/mcp`, then **Connect** → **Tools** → **List Tools**. |
| Type-check | `npm run typecheck` | Runs `cf workers types && tsc`. |
| Test | `npm test` | Runs Vitest inside the Workers runtime. |
| Sign in | `npx cf auth login` | Approve in the browser; check with `npx cf auth whoami`. |
| Deploy | `npm run deploy` | Runs `cf deploy`. Publishes a public URL. |

## Things I ran into

- `cf init` treats a folder that isn't empty as an existing project, so the scaffold was made in a scratch folder and copied in, leaving the bootcamp's `README.md` alone.
- The test first got **403**. The MCP handler checks the `Host` header against an allow-list (it blocks DNS-rebinding attacks), so the test now sends `Host: localhost` like a real client. The server's check was not weakened.
- The first deploy failed because the account had no `workers.dev` subdomain yet. I registered one in the Cloudflare dashboard and deployed again.

## Practice questions

Practice: 1 B, 2 D, 3 A, 4 C, 5 A, 6 C, 7 B, 8 D, 9 B, 10 C, 11 D, 12 C, 13 A, 14 A, 15 D. Score: 15/15.

## Reflection

- **What I learned:** The basics of MCP servers. I used ChatGPT to explain the server, host and client to me in simple words, and how to set a server up locally and on Cloudflare.
- **What was hard, and how I got past it:** I depended on Claude Code for most parts without fully understanding the purpose of MCP. I found Cloudflare Workers, the Inspector, creating the subdomain and setting up the tools hard. <!-- How I got past it: ... -->
- **What I will learn next on my own:** I find MCP concepts interesting, and connecting them to claude.ai and ChatGPT makes them useful in many scenarios, such as ERPs and CRMs.
