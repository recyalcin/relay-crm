# Relay CRM

A small, working sales CRM demonstrating [TensorPass AI Connect](https://github.com/tensorpass/aiconnect) as an embedded, action-capable assistant. The visitor supplies their own supported AI connection; Relay’s application backend does not request or store model API keys. The SDK handles the visitor’s connection; depending on the chosen provider, SDK-managed web credentials may live in browser storage.

![Relay CRM dashboard](docs/workspace.png)

[Watch the 20-second approval-flow recording (MP4)](docs/approval-demo.mp4). The recording shows real SDK/MCP behavior with a deterministic test model, not a live model-provider session.

## Live demo

[Open the hosted Relay CRM demo](https://relay-crm-demo.nativebench64.chatgpt.site). The public deployment uses the same React UI, domain logic and MCP tools, with a Cloudflare Worker adapter and short-lived isolated D1 demo sessions. Live HTTP and MCP verification passed (tool discovery, pipeline read, deal update, activity entry, and session isolation). A live AI provider connection still depends on the visitor's supported AI Wallet or site-key flow; it has not yet been verified with a live model account. Do not enter real customer data.

## What to try

1. Connect your AI provider in the assistant via AI Connect (for example, the AI Wallet browser extension).
2. **“Summarize my pipeline.”** The assistant can read live opportunities and stage totals.
3. **“Move Cedar & Co. to Won.”** The assistant looks up the deal and asks for approval. Approve to move the card, update the revenue and record an activity entry. Decline to leave the CRM unchanged.
4. **“Create a follow-up for Juniper Labs tomorrow.”** When approved, the task appears in the Tasks view.
5. **“Complete the follow-up task for Juniper Labs.”** Clarify the task if needed, review the requested change, and approve.

The manual CRM controls and the assistant use the same domain operations. The application polls the demo workspace after changes, so it reflects MCP writes without reloading.

## Start locally

Requires Node.js 24+ and npm.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:4173 in a browser. The demo initializes fictional data automatically.
No model key is shipped with this repository. AI Connect handles its supported provider connection flow. For the complete AI Connect experience, create a public site key for your intended domain in the [TensorPass site dashboard](https://plan.tensorpass.app/sites). Copy `.env.example` to `.env`, set `VITE_TENSORPASS_SITE_KEY` and restart/rebuild. The domain key also works on localhost and 127.0.0.1. Without it, the wallet-based flow remains available, but the TensorPass free-answer/site-key features are unavailable. For a public deployment you control, follow AI Connect’s domain verification instructions to opt into its site listing. Provider availability depends on AI Connect and your account/browser.

Production build:

```sh
npm run build
npm start
```

The app serves the compiled frontend and the MCP endpoint from one origin. For an HTTPS deployment behind a reverse proxy, set `HOST=0.0.0.0` and `PUBLIC_ORIGIN=https://your-actual-domain` (no trailing slash). Configure any required site key at build time. This is **not a production customer CRM**.

## Architecture

```text
 React + TypeScript CRM ─────── JSON API ─────────────┐
         │                                         │
 AiConnectProvider / AiChatInline                  │
         │                                         │
 visitor's connected model                         │
         │                                         │
 AI Connect approval policy                        │
         │                                         │
         └── MCP Streamable HTTP /api/mcp ────────┤
                                                   ▼
                                     Validated CRM domain operations
                                                   │
                                     Isolated demo session + audit
```

The integration uses the official `@tensorpass/aiconnect` and `@tensorpass/aiconnect-react` 0.1.27 packages, plus the MCP TypeScript SDK. All application code is original and independent of any other framework or proprietary project.

| MCP tool | Intent | Approval |
| --- | --- | --- |
| `list_contacts` | Search contacts | Read-only |
| `get_pipeline` | Inspect deals and totals | Read-only |
| `list_tasks` | Inspect tasks and IDs | Read-only |
| `move_deal` | Change a deal's stage | Ask |
| `create_task` | Schedule a follow-up | Ask |
| `complete_task` | Complete a task | Ask |

See `server/mcp.ts` for tool definitions; `server/domain.ts` for independent Zod validation and shared business logic; `src/main.tsx` for the React integration and approval summaries.

### Deliberate demo boundaries

- All records are fictional; each visitor has a separate in-memory workspace keyed by an HTTP-only, SameSite cookie. Sessions expire and restart clears the data. There is no user account, persistent database, or real customer data.
- MCP mutation tools are annotated as non-read-only and explicitly use AI Connect's ask policy. Approval details display the target and proposed change. **This is a client-side consent UX, not server-enforced authorization or cryptographic approval verification.** A client with the current session cookie can directly invoke the demo API/MCP tools. A real deployment must implement authentication, tenant authorization, server-side approval verification where needed, rate limiting, durable storage and a trusted audit trail.
- The backend validates IDs, stages, dates and field lengths, rejects foreign browser origins and missing sessions on MCP/mutations, deduplicates identical open tasks, treats unchanged stage/completion as no-ops, and supports scoped idempotency keys when supplied by a client. Demo session and task limits bound memory growth.
- Activity attribution distinguishes the API route from the MCP route (not independently verified human/model identity). No external email, money, or irreversible action is supported.

## Verification

```sh
npm run build
npm test
npx playwright install chromium
npm run test:e2e
```

The API tests use the real MCP client and HTTP transport. They verify tool discovery, read-only operations, mutation and audit behavior, separate sessions, invalid inputs, origin rejection, and idempotent retries.

The browser tests replace **only the remote model connection** with a deterministic test wallet. They exercise the real AI Connect React widget, approval/decline policy, actual MCP requests, real backend state and rendered CRM updates. They do not simulate or claim a successful live provider sign-in. Set `CHROMIUM_PATH` if using an existing Chromium binary.

Verified locally: TypeScript & production build, four API tests, two Playwright tests. A real AI Wallet/provider session is still a manual demo step.

## Acknowledgements

Built to explore the TensorPass AI Connect SDK in a practical CRM use case. AI-assisted implementation and testing; review and adapt before using in a real deployment.
