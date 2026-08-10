# Using GTM in a Box from Claude

Contribute strategies and manage your company context from your own Claude session,
without leaving whatever you were working on.

The point is the contribution path. Ingestion starts from a document you already wrote;
this starts from the working session where the knowledge actually lives — you describe how
you ran something, and Claude files it while the detail is still in front of you.

---

## 1. Get a token

Ask Rayyan. Tokens are minted per person:

```bash
npm run mint-token -- you@example.com "Claude Code"
```

The token is shown **once**. Only its SHA-256 hash is stored, so it cannot be recovered —
if you lose it, you get a new one.

**A token acts as you.** Anything done with it is attributed to you and lands in your
company's context. A token pasted into a shared environment gives that environment your
full contribute access. To revoke one, delete its row from `api_tokens`; verification hashes
and looks up on every request, so revocation is immediate.

## 2. Connect

**Claude Code:**

```bash
claude mcp add --transport http gtm \
  "https://gtm-in-a-box-qgv7.vercel.app/api/mcp" \
  --header "Authorization: Bearer $GTM_API_TOKEN"
```

There is also a `.mcp.json` in the repo. It interpolates `${GTM_API_TOKEN}` from your
environment, so no token is ever committed.

**Claude Desktop:** Settings → Connectors → Add custom connector, and give it this URL:

```
https://gtm-in-a-box-qgv7.vercel.app/api/mcp?token=<your token>
```

The custom connector takes a URL and nothing else — there is no field for a header, and
this server speaks bearer tokens rather than OAuth, so the token has to travel in the URL.

**That URL is a credential.** Unlike a header, a URL is written to logs by every hop that
handles the request, and it sits in your connector settings in clear text. Prefer the header
wherever the client supports one, keep the connector URL to your own machine, and revoke the
token rather than trying to scrub it if it gets out. `/account` mints and revokes.

## 3. Verify

Ask Claude to call `whoami`. It returns your name, email and org id.

Do this first every time something looks wrong. An unreachable server and a bad token look
identical from the client, and `whoami` is what separates them.

---

## Tools

### Read — these change nothing

| Tool | What it does |
|---|---|
| `whoami` | who this token acts as |
| `list_jtbds` | the published categories a strategy can be filed under |
| `search_strategies` | full-text search across the shared library, grouped by category |
| `get_strategies` | the full strategies in one category, with motions and assets |
| `list_my_drafts` | your unfinished strategies — visible only to you |
| `get_org_context` | what is filed as context about your company |
| `list_tools` | the shared GTM tool directory, with ratings and every review |
| `list_my_tool_reviews` | the tool reviews you have already written |

Search and `get_strategies` return **published strategies only**. Nobody's drafts appear in
them, including your own.

### Write — drafts, which only you can see

| Tool | What it does |
|---|---|
| `create_draft_strategy` | files a new strategy as a draft |
| `update_draft_strategy` | revises one of your drafts |

Claude can write and revise drafts freely. Nothing it creates reaches the shared library on
its own — **a strategy is never born published**, exactly as with an uploaded transcript.

`update_draft_strategy` sends the whole strategy, not a patch: fields you omit are cleared.

### Write — gated, requires `confirm: true`

| Tool | Why it asks |
|---|---|
| `publish_strategy` | enters shared knowledge every founder reads |
| `discard_draft` | destroys work, permanently |
| `add_org_context` | see below — this one is about cost |
| `remove_org_context` | destroys a document feeding every brief |
| `review_tool` | goes straight into the shared directory, and replaces your own previous review if there is one |
| `delete_my_tool_review` | destroys work, permanently |

**Claude asking you to confirm is the system working, not a bug.** The gate is enforced on
the server, not by instructions in a prompt, so it cannot be talked around. Claude will show
you what is about to happen and then call again.

This is not about trust. It is the same reason ingestion never auto-publishes: an eager
agent that publishes eleven half-finished strategies into shared knowledge is a real problem
no matter who is running it.

**`add_org_context` is gated for cost.** Context documents sit after the prompt-cache
breakpoint, so every one you file is re-sent, uncached, on every brief, chat answer and
suggestion your workspace generates from then on — against a 300,000-character cap. Prefer
one durable document over many small ones.

`publish_strategy` refuses while any `[NEED FROM YOU]` marker remains, and names the fields
that still need filling. Clearing the markers is what makes a draft publishable, on this path
and in the web form alike.

### Not available on purpose

- **Proposing a category.** It writes into the taxonomy every founder's library is organised
  by, and an agent that cannot find a fitting category will invent one rather than admit
  defeat. Pick from `list_jtbds`; if nothing fits, propose it in the app.
- **Chat.** You are already in Claude. `search_strategies` and `get_strategies` give your
  session the same grounding directly, and it will do better with them than a round-trip
  through a smaller context.
- **Projects.** Out of scope for the app itself.

---

## Troubleshooting

**Everything returns 401.**
- Does the token start with `pbk_`? Anything else is rejected before a database lookup — a
  pasted Supabase session token is the usual culprit.
- Was it minted against the same database you are calling? A token from a local run will not
  work against the deployment.
- Has the row been deleted? That is what revocation is. Get a new token.

**Cannot connect at all.** Separate reachability from auth:

```bash
curl -H "Authorization: Bearer $GTM_API_TOKEN" \
  https://gtm-in-a-box-qgv7.vercel.app/api/mcp
```

- `{"error":"unauthorized"}` — the server is up and your token was rejected.
- `{"error":"Not signed in"}` — you are being answered by `proxy.ts`, not the MCP route.
  That means the route's matcher exclusion is not deployed.
- Anything else, or a timeout — the deployment is not up.

**Claude Desktop says it "couldn't register with the sign-in service".** Desktop probes
`/.well-known/oauth-protected-resource` before it will use a connector. That path must
return **404**, which tells it this server does not do OAuth and to carry on with the token
in the URL. If `proxy.ts` is guarding the path instead, it answers **307** to `/sign-in`,
Desktop reads that as an OAuth service and fails to register against it. Check with:

```bash
curl -sI https://gtm-in-a-box-qgv7.vercel.app/.well-known/oauth-protected-resource | head -1
```

A 307 means the `.well-known` exclusion in the proxy matcher is not deployed.

**A tool errored and Claude retried into the same wall.** Read the error text; these tools
throw with a message meant for you, not a status code. "Not confirmed" means it is waiting
on your go-ahead. "This draft still needs: …" lists the fields blocking publication.

**A published strategy is not on the dashboard yet.** Publishing revalidates `/dashboard`
and `/hive`, but a page you already had open will not update itself — reload it.
