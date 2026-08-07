# MCP server

**Goal:** Let a founder contribute playbooks and manage company context from their own
Claude session, against the same functions the web UI calls.

**Status:** design approved 2026-08-07, not yet planned or built.

---

## Scope

Phase 7's second half. Majordomo shipped first and is done.

**In:** company context, contributing playbooks, and the library reads that contributing
requires — you cannot file a play without the catalog to file it under.

**Out:** chat and projects, cut deliberately. A chat tool is Claude asking Claude: once
`search_playbooks` and `get_playbook` exist, the calling session has the same grounding
directly and synthesises it with far more context than a Sonnet round-trip gets. Projects
are project-management-lite, which the roadmap already rules out of scope.

**Also out: an extraction tool wrapping `lib/ingest`.** Same argument — the calling
session can read the document itself and call `create_draft_playbook`. Note the
consequence: `lib/ingest` was kept free of `next/*` imports specifically so a
separate-process MCP server could import it, and this design needs neither the separate
process nor the tool. The constraint costs nothing to keep and preserves the option, but
**`surface: 'mcp'` will record zero spend at first** — no MCP tool calls Claude, because
the intelligence is the calling session.

## What the identity is actually for

This server does not have a confidentiality problem. It serves a community of founders
whose stated purpose is sharing GTM playbooks with each other; the sharing is the product.
Designing it as though the threat were a reader would be solving the wrong problem.

Three things do matter, and only one of them is security:

**1. Attribution — the reason tokens exist.** A contribution needs an author and context
needs a company. Without a per-founder token, `created_by` and `org_id` would depend on
the calling agent honestly reporting who it is, which is exactly the class of thing agents
get wrong. The token is an identity, not a wall.

**2. Two correctness predicates.** Neither is about secrecy; both produce bad output when
violated:

- *Drafts are visible only to their author.* Draft playbooks carry `[NEED FROM YOU]`
  markers and thin, model-guessed fields — that is why nothing is born published. If
  drafts reach library-wide search, every founder's unfinished work appears in everyone's
  results and gets injected into briefs as vetted knowledge. The library degrades into
  noise.
- *Context docs belong to one org.* `org_context_docs` feed every brief, chat turn and
  suggestion. One founder's context reaching another's brief produces a brief that
  confidently advises a company using someone else's ICP.

**3. One genuine security requirement.** The route is a write endpoint on the public
internet once deployed. Unauthenticated, it gets found and filled with garbage. That is
bearer-token checking — small, and not the interesting part.

### Why not RLS, and why this is not a regression

An earlier draft of this design minted a Supabase JWT per token so the caller's own RLS
policies would do the authorizing. **That is not possible on this project.** Its current
JWT signing key is ECC (P-256): Supabase holds the private key and does not expose it, so
the app cannot mint a token Supabase will accept. The legacy HS256 shared secret still
exists but has been rotated to *previous key* status — it verifies unexpired tokens and is
marked for revocation. Signing with it would work today and break silently on revocation.

The alternative that does preserve real RLS — `auth.admin.generateLink` followed by
`verifyOtp` to obtain a genuine session — was rejected: two extra Supabase round-trips in
the hot path of every tool call, a real session and refresh token minted each time, and
exposure to Supabase's token-generation rate limits once several founders' agents are
calling tools.

So tools use the service-role client, which bypasses RLS. What makes that tolerable is
the scope cut: with chats and projects gone, the entire scoping surface is the *two*
predicates above rather than a twelve-way matrix. **This spec states plainly where the
property now lives: in `lib/mcp/scope.ts` and in the tests that pin it, not in the
database.** Do not describe these tools as "protected by RLS" anywhere in the code or
docs; they are not.

**Do not re-propose JWT minting** without first checking whether the project's signing key
generation has changed.

## Architecture

Files, each with one responsibility:

| File | Responsibility |
|---|---|
| `supabase/migrations/2026-08-07-api-tokens.sql` | the `api_tokens` table |
| `lib/mcp/token.ts` | generate and verify a bearer token — pure crypto plus one lookup |
| `lib/mcp/identity.ts` | bearer string → `{ profileId, orgId, displayName, email }` |
| `lib/mcp/scope.ts` | the two correctness predicates, and nothing else |
| `lib/mcp/confirm.ts` | `assertConfirmed` |
| `lib/contribute/write.ts` | the extracted playbook write path, shared with the web UI |
| `app/api/mcp/route.ts` | the MCP handler: authenticate, then register tools over the identity |
| `scripts/mint-token.ts` | CLI that mints a token for an email |

**Remote HTTP route, not a local stdio server.** The app already has a deployed backend
and a database. A stdio server would need its own copy of the Supabase credentials on
every founder's laptop, would drift from the app's logic the moment either side changed,
and has no deploy story. An in-app route reuses the deployment, the env vars and the exact
functions the web UI calls — and it can call `revalidatePath`, which matters: an MCP
publish must not leave `/dashboard` and `/hive` stale for web visitors.

**Stateless and per-request.** Authenticate first; then build a handler whose tool
closures capture the resolved identity. No session state, no session ids. Rebuilding per
request is closure allocation, and it is what makes it structurally impossible for a tool
to run without an identity.

Export the same function as GET, POST and DELETE — the MCP transport uses all three.

**`proxy.ts` must exclude this route.** Next 16 renames `middleware.ts` to `proxy.ts`, and
this app's returns 401 for **any** `/api/*` request lacking a Supabase *cookie* session.
MCP clients present a bearer token and have no cookie, so every request would be rejected
before reaching the route — confirmed against the live deployment, where `/api/mcp`
already answers 401 rather than 404. The exclusion goes in the matcher rather than as an
early return inside `proxy()`, which also skips a pointless `auth.getUser()` round trip on
every tool call.

The consequence is worth stating: this moves **all** authentication for the route onto the
route itself. The "no bearer → 401" test stops being a formality and becomes the thing
standing between an anonymous request and the tools.

**Dependency:** `mcp-handler` ^2 with `@modelcontextprotocol/server` ^2. It requires zod
^4.2 (this repo has ^4.4.3) and Node 20+ (running 23), and returns a Web-standard handler
mountable at any App Router route.

## Tokens

```sql
create table api_tokens (
  id           uuid primary key default gen_random_uuid(),
  profile_id   uuid not null references profiles(id) on delete cascade,
  token_hash   text unique not null,
  label        text not null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);
```

Rules, each with a reason:

- **Prefix `pbk_`, then 32 random bytes base64url.** The prefix lets verification reject a
  pasted Supabase session JWT before any database work, and makes the token greppable by
  secret scanners.
- **Store only the SHA-256 hash.** Shown once at mint time, unrecoverable after.
- **Revocation is deleting the row.** No `revoked_at` flag to forget to check. Immediate,
  because verification hashes and looks up on every request.
- **`last_used_at` is best-effort.** A failed write must never fail authentication.
- **Minting goes through the same function the server verifies with**, so the prefix and
  hash algorithm cannot drift between the script and the route.

RLS is enabled on the table with a single policy letting a founder select their own rows,
so a future UI can list them. The route reads it with the service client, because at that
point no identity exists yet — this is the one legitimate service-client use in the auth
path, and it touches no user content.

## The two predicates

`lib/mcp/scope.ts` is the only place either rule is written. **No tool composes a raw
query.**

```ts
/** Drafts are visible to their author alone. The service client bypasses RLS,
 *  so this filter is the whole guarantee — see the spec's identity section. */
export async function getMyDrafts(db: SupabaseClient, profileId: string)

/** Context belongs to one org. Same note applies. */
export async function getOrgContext(db: SupabaseClient, orgId: string)
export async function addOrgContext(db: SupabaseClient, orgId: string, doc: {...})
export async function removeOrgContext(db: SupabaseClient, orgId: string, docId: string)
```

Library reads need no predicate at all: `kb_read` is `using (true)`, so every authenticated
user already sees the whole catalog, and `lib/retrieval/jtbd.ts` filters to
`status = 'published'` before anything is returned. A service client reads exactly what a
web user would. Those tools therefore reuse `getJtbdList`, `getPlaybooksForJtbd`,
`getPlaybookSearchIndex` and `searchLibrary` unchanged — every one already takes an
injected `SupabaseClient` as its first argument.

**Deletes must verify their result.** Under any client a `DELETE` matching no row returns
success with zero rows affected rather than erroring. `removeOrgContext` inspects
`.select('id')` and reports "not found" when nothing came back, the way
`deleteOrphanedPlaybook` already does.

## Tool surface

### Tier 1 — read, or writes only the author can see

| Tool | Wraps |
|---|---|
| `whoami` | the resolved identity |
| `list_jtbds` | `getJtbdList` |
| `search_playbooks` | `getPlaybookSearchIndex` + `searchLibrary` |
| `get_playbook` | `getPlaybooksForJtbd` |
| `list_my_drafts` | `getMyDrafts` |
| `get_org_context` | `getOrgContext` |
| `create_draft_playbook` | `lib/contribute/write.ts`, status forced to `needs_review` |
| `update_draft_playbook` | `lib/contribute/write.ts`, draft only |

`whoami` is the first tool to write. "Ask Claude to call `whoami`" is the entire
verification step in the setup doc, and it separates "server unreachable" from "token
wrong" in one call.

### Tier 2 — requires `confirm: true`, enforced server-side

| Tool | Why gated |
|---|---|
| `publish_playbook` | enters shared knowledge every founder reads |
| `discard_draft` | destroys work |
| `add_org_context` | see the cost note below |
| `remove_org_context` | destroys a document feeding every brief |

The gate is not about trust. It is the same reason ingestion never auto-publishes: an
eager agent that publishes eleven half-finished playbooks into the shared library is a
real problem regardless of who is running it.

**`add_org_context` is gated for cost, not safety.** Context docs sit after the
prompt-cache breakpoint, so every document added is re-sent uncached on every brief, chat
turn and suggestions refresh from then on, against a 300,000-character cap
(`MAX_ORG_CONTEXT_CHARS`). Its confirm summary must say so.

```ts
export function assertConfirmed(input: { confirm?: boolean }, summary: string): void {
  if (input.confirm !== true) {
    throw new Error(
      `Not confirmed: this would ${summary}. Show the user exactly what will happen and ` +
      `get their explicit go-ahead, then call this tool again with confirm: true.`,
    )
  }
}
```

`confirm` is **optional in the zod schema on purpose** — the model sees the field and can
make a first exploratory call — but anything other than literal `true` is rejected. Call it
as the first line of the handler, before any write. The error message is the UX: it tells
the model exactly what to do next, so the rejection is a speed bump rather than a dead end.

The `summary` must read the way a human counts. A summary that says "publish draft 2" when
the tool acts on index 2 of a zero-based list means the human approves one thing and the
tool does another.

**`propose_category` is deliberately absent.** It writes into the shared taxonomy every
founder's library is organised by, and an agent that cannot find a fitting category will
propose one rather than admit defeat. The agent picks from the catalog; a founder proposes
in the app. Taxonomy changes stay human.

## Extracting the write path

`app/(app)/contribute/actions.ts` is 652 lines and holds the whole write path behind
`'use server'`. MCP tools cannot call server actions, so `submitPlaybook` and
`updateDraftPlaybook` move their bodies to `lib/contribute/write.ts`, which both the
server action and the MCP tool call. The file is overdue for this split on its own merits.

Three constraints on the extracted module, each learned the hard way:

- **It must not be a `'use server'` module.** Every export of one is a public,
  directly-callable endpoint. `createPlaybook(db, identity, …)` published that way would be
  an unauthenticated write taking an attacker-supplied identity. Plain module.
- **It must not import `next/cache`.** `revalidatePath` stays in each caller: the server
  action revalidates as it does today, and the MCP route revalidates after a publish. An
  extracted function that called it would be coupling the shared write path to a Next
  request context.
- **The FormData boundary stays in the action.** `parsePlaybookForm(formData)` is the web
  form's business. The extracted function takes the already-parsed `PlaybookFormInput`, so
  the MCP tool builds that value from its zod-validated arguments instead of faking a
  `FormData`.

The signature follows what `preparePlaybook` already accepts — it takes
`status: PlaybookStatus = 'published'` as its sixth parameter today, so drafts are a
parameter rather than a second code path:

```ts
/** `profileId` is also the auth user id — profiles.id references auth.users(id) —
 *  so it is what `preparePlaybook` receives as `createdBy`. One name for one value,
 *  everywhere. */
export type WriteIdentity = {
  profileId: string
  orgId: string
  displayName: string
  email: string | null
}

export async function createPlaybook(
  db: SupabaseClient,
  identity: WriteIdentity,
  input: PlaybookFormInput,
  status: PlaybookStatus,
): Promise<{ ok: true; playbookId: string } | { ok: false; error: string }>
```

`lib/mcp/identity.ts` returns this same `WriteIdentity` shape, so nothing has to be
renamed or repacked between resolving the caller and writing as them.

Everything the current action does between parsing and returning moves across unchanged:
the org-slug-to-company match (only set when a row genuinely exists, or the FK fails for
every real contribution), the display-name fallback to email when the trimmed name is
empty, `resolveContributorId`, the published-category check, and the orphan cleanup that
deletes the parent playbook when a motions or assets insert fails.

**The invariant that carries over: an MCP-created row is never born published.**
`create_draft_playbook` passes `'needs_review'` unconditionally, exactly as
`candidateToRow` does for ingestion.

### Status is the caller's decision, never inferred inside the shared function

This is the one place the extraction could quietly undo the Tier 2 gate, and it needs
stating precisely.

On the web, `updateDraftPlaybook` **publishes as a side effect**: it recomputes status
from `hasPlaceholder` plus `normalizeConfidence`, so clearing the markers is what promotes
a draft. That is right for a founder working through the form — it is a deliberate act.

Ported naively, it is a hole. `update_draft_playbook` is Tier 1; if it inherited that
recomputation, an agent could publish into the shared library by clearing markers and
never touching the gated tool. The gate would be decorative.

So the extracted write path **never decides status for itself.** It takes a
`PlaybookStatus` and applies it:

- `update_draft_playbook` (Tier 1) always passes `'needs_review'`. It cannot publish,
  whatever the markers say.
- `publish_playbook` (Tier 2) is the only caller that computes the promoted status, from
  `hasPlaceholder` and `normalizeConfidence` — the same rule the form uses, so a draft
  still cannot be published in a shape a typed contribution could not reach. If markers
  remain, it refuses and names them rather than silently saving a draft, so the agent
  learns what is missing.
- The web server action keeps today's behaviour exactly, by computing the status itself
  and passing it in.

Every path reaches the same rule; only the gated one is allowed to promote. Locating the
decision in the callers rather than the shared function is deliberate — a property
enforced inside a helper that three callers reach by different routes is a property nobody
can check by reading a call site.

## Return values and failures

- **Return JSON as text:** `{ content: [{ type: 'text', text: JSON.stringify(result) }] }`.
- **Throw on failure.** Tool errors reach the model as errors; a success-shaped payload
  with an embedded `error` field gets skimmed past.
- **Descriptions are prompt, not documentation.** They are the only thing steering the
  model, so they carry consequences, not just capability — and for this app they also carry
  editorial norms, because a Claude session working through MCP will read them and nothing
  else about what makes a good playbook. Enforce in code every constraint asserted in
  prose.

## Testing

`vitest.config.ts` runs only `**/__tests__/**/*.test.ts`, so these are node tests over
`lib/`, plus route-level tests that drive the real handler.

1. **The two predicates — written before the tools.** Table-driven: founder A's token must
   not see founder B's drafts, and must not see founder B's org context. With RLS no longer
   backstopping, this suite *is* the guarantee rather than a second opinion, which is why
   it comes first.
2. **The Tier 2 gate.** Table-driven over every gated tool, driving the real route, with
   the write functions mocked to assert the mutation **was never called** — not merely that
   an error came back. Each row also asserts the tool's own confirm summary, so a passing
   test cannot come from an unrelated error that happens to mention confirmation. A new
   Tier 2 tool that forgets `assertConfirmed` fails here.
3. **`update_draft_playbook` cannot publish.** Give it input with every marker cleared and
   a confident `confidence` — the exact shape that publishes through the web form — and
   assert the row is still `needs_review`. This is the test for the hole described above,
   and it is the one that fails if someone later "tidies" the status decision back inside
   the shared write function.
4. **Token round-trip.** Generate, hash, verify; a wrong prefix is rejected before any
   lookup; a deleted row fails verification.
5. **Auth.** No bearer → 401. Valid bearer → not 401.
6. **`assertConfirmed`** unit tests.

The extracted `lib/contribute/write.ts` inherits no tests, because the server action never
had any — `vitest` cannot test a server action here. Extracting it into a plain module
that takes an injected client is what finally makes that path testable, and the predicate
tests above are the first to exercise it.

## Distribution

`.mcp.json` at the repo root, with interpolation so no token is committed:

```json
{
  "mcpServers": {
    "gtm": {
      "type": "http",
      "url": "https://<deployment>/api/mcp",
      "headers": { "Authorization": "Bearer ${GTM_API_TOKEN}" }
    }
  }
}
```

The path to recommend is the CLI instead:

```bash
claude mcp add --transport http gtm "$GTM_URL/api/mcp" \
  --header "Authorization: Bearer $GTM_API_TOKEN"
```

`docs/mcp.md` covers: mint a token → install → verify with `whoami` → tool reference split
by tier → troubleshooting. The troubleshooting section that actually gets used: the token
does not start with `pbk_`; the token was minted against a different environment's database
than the one being called; the row was deleted, so the token is revoked; and
`curl -H "Authorization: Bearer …" https://…/api/mcp` to isolate reachability from auth.

**A token acts as the person it was minted for.** Say so in the doc — a token pasted into a
shared environment is that founder's full contribute access.

## Out of scope

- Chat, projects, tool reviews, category proposals, and an extraction tool — each argued
  above.
- **Reading spend back into the app.** Majordomo's dashboard is that surface.
- **A token-management UI.** Minting is a CLI script; the RLS policy on `api_tokens`
  anticipates a UI without building one.
- **Rate limiting.** Tokens are per-founder and revocable by deleting a row, which is
  enough for a community of this size.
