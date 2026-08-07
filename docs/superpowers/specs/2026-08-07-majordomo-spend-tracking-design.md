# Majordomo spend tracking

**Goal:** Route every Claude call through the Majordomo observability gateway, tagged so
that spend is attributable to a feature, a surface, an environment and an org — and so
that a chat turn's two model calls roll up as one run rather than two unrelated rows.

**Status:** design approved 2026-08-07, not yet planned or built.

**Sources:** `https://docs.gomajordomo.com` — specifically `reference/headers.md`,
`guides/metadata-keys.md`, `guides/agent-runs.md`, `integrations/connect.md`. Every
header name, the base URL and the activation step below come from those pages rather
than from the handoff doc, which was written against a different app.

---

## Scope

Phase 7 was always two independent projects that get conflated because both are "AI
plumbing". This spec covers only the first:

| | Majordomo | MCP server |
|---|---|---|
| What | Observability gateway in front of the Anthropic API | Protocol surface letting Claude call this app's functions |
| Blast radius | One file, six call sites | A new authenticated write API over a shared knowledge base |
| Risk | Near zero — no-ops when unconfigured | High |

Majordomo goes first because it is an afternoon's work, it immediately answers "what is
each AI feature costing us", and it means that when the MCP server later drives Claude
calls, that spend arrives already tagged rather than as an untagged blob that cannot be
reconstructed afterwards.

The MCP server gets its own spec. Nothing here depends on it beyond reserving one value
of the `Surface` dimension.

## How the gateway works

Majordomo is a pass-through: point the SDK's `baseURL` at it, send an app-wide
`mdm_sk_…` key in `X-Majordomo-Key`, and the real Anthropic key still travels in the
standard `Authorization` header, untouched. Majordomo observes auth; it does not replace
it.

Three facts from the header reference that shape the design:

- **Any `X-Majordomo-*` header becomes a metadata dimension**, stored with the prefix
  stripped — so `X-Majordomo-Org` is queryable as `Org`. There is no fixed set and no
  pre-registration.
- **Reserved names are excluded** from metadata treatment: `X-Majordomo-Key`,
  `-Provider`, `-Provider-Alias`, `-Client`, and the three agent-run headers. None of the
  dimension names chosen below collides with those.
- **`X-Majordomo-*` headers are not forwarded upstream.** So there is no risk of the
  Anthropic API rejecting a request because of a header Majordomo added or we set.

The Anthropic base URL is `https://gateway.gomajordomo.com` — **no `/v1` suffix**. The
`/v1` in Majordomo's OpenAI examples is there because the OpenAI SDK expects it in the
base URL; the Anthropic SDK appends `/v1/messages` itself, so including it would produce
`/v1/v1/messages`.

## The factory

`lib/anthropic.ts` today exports a memoised singleton:

```ts
let client: Anthropic | null = null

export function getAnthropicClient(): Anthropic {
  if (!client) client = new Anthropic()
  return client
}
```

It becomes a tagged factory plus a pure header builder:

```ts
import type { CallPath } from './prompts/model'

/** Where the call came from. 'mcp' is unused until the MCP server exists; the
 *  dimension is declared now because a dimension added later cannot backfill
 *  the spend data recorded before it. */
export type Surface = 'web' | 'mcp'

export type CallTag = {
  feature: CallPath
  surface: Surface
  /** orgs.id. A uuid, deliberately — never an email, playbook title or any
   *  other free text. These headers go to a third party and become dashboard
   *  facets. */
  orgId: string
  /** Set only where one user action produces more than one model call, so the
   *  calls roll up as a single run. See "Runs" below. */
  traceId?: string
  /** Human-readable label for this call in the run waterfall. Defaults to the
   *  model name upstream, which is useless when every call is the same model. */
  spanName?: string
}

/** Null when the gateway is not configured, which is what makes tracking
 *  strictly additive. Pure, so it is unit-testable without reaching into the
 *  SDK client's private options. */
export function majordomoHeaders(tag: CallTag): Record<string, string> | null {
  const key = process.env.MAJORDOMO_API_KEY
  if (!key) return null
  return {
    'X-Majordomo-Key': key,
    // The gateway infers the provider from the request path. Stating it
    // removes that inference from the critical path for one header's cost.
    'X-Majordomo-Provider': 'anthropic',
    'X-Majordomo-Feature': tag.feature,
    'X-Majordomo-Surface': tag.surface,
    // `||`, never `??`: Vercel sets VERCEL_ENV to the empty string in local
    // dev rather than leaving it undefined, so `??` would tag every dev call
    // as "". This exact line was a review finding on the app this pattern
    // came from.
    'X-Majordomo-Environment': process.env.VERCEL_ENV || 'development',
    'X-Majordomo-Org': tag.orgId,
    ...(tag.traceId ? { 'X-Majordomo-Trace-Id': tag.traceId } : {}),
    ...(tag.spanName ? { 'X-Majordomo-Span-Name': tag.spanName } : {}),
  }
}

export function getAnthropicClient(tag: CallTag): Anthropic {
  if (typeof window !== 'undefined') {
    throw new Error(
      'getAnthropicClient() must never run in the browser — it holds the gateway key.',
    )
  }
  const headers = majordomoHeaders(tag)
  if (!headers) return new Anthropic()
  return new Anthropic({
    baseURL: 'https://gateway.gomajordomo.com',
    defaultHeaders: headers,
  })
}
```

`new Anthropic()` keeps reading `ANTHROPIC_API_KEY` from the environment implicitly. The
app has one org-owned Anthropic key, so there is no per-tenant key to thread through the
signature — which is also why per-org attribution has to come from a header rather than
from which key was used.

## Runs: the chat turn is two calls

`app/api/chat/route.ts` makes **two** model calls for one user question — a `classify`
call, then the `chat` answer. Untagged, those are two unrelated rows and "what does a
chat turn cost" cannot be answered without knowing to add them together.

`X-Majordomo-Trace-Id` groups calls into one run; the dashboard then shows rolled-up cost,
tokens, call count and duration per run. So the chat route generates one `crypto.randomUUID()`
per request and passes it to both calls, with `spanName` of `classify` and `answer`.

Trace ids go **only** where a single user action produces more than one call. That is the
chat route and nowhere else today — brief, suggestions, ingest and project suggestion are
each a single call, and giving each its own single-call "run" would fill the Runs view
with thousands of entries that say nothing the Feature dimension does not already say.

`X-Majordomo-Span-Path` is for nesting a call tree. Two sibling calls need no hierarchy,
so it is omitted. It becomes relevant if the MCP server ever fans out.

## Dimensions

| Header | Value | Answers |
|---|---|---|
| `X-Majordomo-Feature` | the `CallPath` | what does each AI feature cost |
| `X-Majordomo-Surface` | `web` \| `mcp` | app usage vs. people working from Claude |
| `X-Majordomo-Environment` | `VERCEL_ENV \|\| 'development'` | keeps dev noise out of production numbers |
| `X-Majordomo-Org` | `orgs.id` uuid | which founder org is burning the spend |

**Never put PII in a header dimension** — Majordomo's own guidance, and it matters more
here than in a single-tenant app. Org ids and profile ids are opaque and fine; emails,
org names, playbook titles and any free text are not. These become dashboard facets
visible to anyone with dashboard access.

Ingest-time features are the ones that surprise people on the bill, because they scale
with contribution volume rather than with active usage. `ingest` being its own `CallPath`
means it is already separated from read-time features.

### Every dimension needs one manual activation, in the dashboard

Metadata keys are auto-discovered but **not indexed until switched on by hand.** After the
first tagged request each key appears under **Usage → Metadata Keys** with a request count
and an approximate unique-value count; it must be toggled **Active** there before it can be
filtered on.

This applies to all four — `Feature`, `Surface`, `Environment` and `Org`. Majordomo
publishes a list of recommended dimension names, but states there is no fixed or promoted
set, so appearing on that list confers no special indexing status. Assume nothing is
queryable until toggled.

This is a setup step, not a code step, and it is the single most likely thing to read as
"the tagging is broken" — the data is being recorded correctly the whole time.

## Call sites

Six calls across five files. Five already have the org in scope.

| File | Call | Feature | Org available? |
|---|---|---|---|
| `app/api/brief/[jtbdId]/route.ts` | brief stream | `brief` | yes — `org.id` |
| `app/api/chat/route.ts` | classify | `classify` | yes — `org.id` |
| `app/api/chat/route.ts` | chat stream | `chat` | yes — `org.id` |
| `app/api/suggestions/route.ts` | suggestions | `suggestions` | yes — `org.id` |
| `app/api/ingest/extract/route.ts` | extraction | `ingest` | **no** |
| `app/(app)/projects/actions.ts` | task suggestion | `project_suggest` | yes — `args.org.id` |

All six pass `surface: 'web'`. The two chat calls additionally share a `traceId` and carry
`spanName`.

Two call sites need more than a one-token change:

- **`app/api/ingest/extract/route.ts`** authenticates the user but never loads the
  profile, so it needs one added `profiles.select('org_id')` query. One round trip on a
  route that already sets `maxDuration = 300`; the cost is not measurable.
- **`app/api/chat/route.ts`** currently assigns one `anthropic` client to a variable and
  reuses it for both calls. Since the two calls now carry different features and span
  names, it constructs two clients instead. That is correct rather than wasteful — they
  are genuinely different calls.

`.env.example` gains `MAJORDOMO_API_KEY=` with a comment saying that leaving it unset
disables tracking, matching how `ADMIN_EMAILS` already documents its fail-closed default.
The key itself is already in `.env.local`.

## Four deliberate divergences from the handoff doc

The handoff doc describes a working implementation in a different app. Each departure is
forced by something concrete here, not by preference.

### No hand-maintained feature union

The doc keeps a `MajordomoFeature` string-literal union in sync by hand, noting that a
typo'd tag silently creates a new dashboard bucket and splits the spend data.

This repo already has that union. `CallPath` in `lib/prompts/model.ts` enumerates every
Claude-calling path, and both `EFFORT` and `MAX_TOKENS` are declared `Record<CallPath, …>`
— so a new LLM path already fails to compile until it is declared there. Reusing
`CallPath` as the feature tag means the tag cannot be forgotten by construction, and there
is no second list to drift out of sync with the first.

`handoff` is declared in `CallPath` but has no params builder and no call site. It will be
a legal tag that nothing emits. Harmless, and out of scope to clean up here.

### No `import 'server-only'`

The doc puts `server-only` at the top of its module, correctly, since the module holds a
gateway key.

Here it would break the 13 existing tests in `lib/__tests__/anthropic.test.ts`. Vitest
runs `environment: 'node'` without the `react-server` export condition, so importing
`server-only` throws. `lib/supabase/service.ts` hit this same wall guarding a more
dangerous secret — the service-role key — and documents the resolution in a comment: a
runtime `typeof window !== 'undefined'` guard instead of the import. This spec follows that
established precedent, so the gateway key gets exactly the protection the service-role key
already has.

### No memoised client

The doc's factory suits one client per feature. Once `orgId` and `traceId` are dimensions,
the cache key would have to include them, and a map keyed on (feature, surface, org, trace)
grows without bound.

So the client is constructed per call. An SDK client is a small object over `fetch`; Node's
undici keeps its own connection pool, so nothing is lost to connection churn, and the
allocation is negligible beside a Claude call that runs for seconds and costs cents.

The alternative considered and rejected: one module-level client plus per-request headers
via the SDK's `RequestOptions` second argument, which is what Majordomo's own examples show
and which the SDK supports on both `create` and `stream`. It was rejected because
`.stream(params)` with the options argument omitted still compiles, so nothing stops a new
call site from going untagged. A required `tag` parameter makes that a type error. This
codebase has already been bitten once by a safety property placed where it could be
bypassed; a convention is not enforcement.

### Headers built by a pure function

The SDK keeps `defaultHeaders` on a private options object. Asserting on the headers
through a constructed client would mean reaching into internals that can change on any
minor version bump. Extracting `majordomoHeaders` makes the part with the actual logic —
the configured/unconfigured branch, the `VERCEL_ENV` fallback, the optional trace headers —
directly testable, matching how the rest of `lib/` is structured: pure functions tested,
thin wiring not.

## The failure mode this introduces

Configuring the gateway puts a third party in the request path of every Claude call. If
Majordomo is down or slow, briefs, chat, suggestions and ingestion are down or slow with
it. This is inherent to a pass-through gateway and is not mitigated by anything in this
design.

The escape hatch is that unsetting `MAJORDOMO_API_KEY` restores direct Anthropic calls with
no code change — on Vercel, an environment variable change and a redeploy. That is worth
knowing before the demo rather than discovering during it.

The SDK's default `maxRetries` of 2 continues to apply, now against the gateway.

## Testing

`lib/__tests__/anthropic.test.ts` gains a `majordomoHeaders` block. The existing 13 tests
on the params builders are untouched.

Tests must set and restore `process.env` around each case, since the functions read it at
call time:

- unset `MAJORDOMO_API_KEY` → returns `null`
- set → returns the key, provider, feature, surface, environment and org headers, each
  with the expected value
- `VERCEL_ENV` unset → `X-Majordomo-Environment` is `development`
- **`VERCEL_ENV` set to the empty string → `X-Majordomo-Environment` is `development`.**
  This is the `??`-vs-`||` bug pinned as a regression test; it is the one case a careless
  refactor would reintroduce, and the one an unpinned implementation gets wrong.
- `VERCEL_ENV='production'` → passed through unchanged
- no `traceId` → neither `X-Majordomo-Trace-Id` nor `X-Majordomo-Span-Name` is present at
  all, rather than present-and-empty
- `traceId` and `spanName` given → both present with those values

Plus one factory test, which needs no SDK internals because `baseURL` is public on the
client:

- unconfigured → `client.baseURL` is unchanged from the SDK default
- configured → `client.baseURL` is `https://gateway.gomajordomo.com`, with no `/v1`

## Verification run

Building this is not the point; reading the dashboard is. After the call sites are tagged,
one real brief and one real chat turn through the gateway settle four things:

1. **Does Majordomo pass `output_config` through?** Every call in this app sends
   `output_config` for effort and structured output, and it is not a field the gateway's
   docs mention. If it is stripped, structured output breaks and briefs fail; if it is
   rejected, every call 400s. **This is a gate on the rest of the work** — verify it
   against a single tagged call site before touching the other five. It also decides
   whether the effort sweep, deferred precisely until Majordomo could measure it, is
   unblocked at all.
2. **Does streaming survive the proxy?** Every call in this app streams. The docs do not
   address streaming behaviour. Same single call site, same gate.
3. **Are prompt-cache tokens reported?** The docs say caching tokens are "tracked and
   priced separately", so this is expected to work — confirm the number appears.
4. **Has the ingest cache breakpoint ever actually cached?** Reading that number answers a
   question open since Phase 5. The cached prefix — `INGEST_SYSTEM` plus the catalog,
   roughly 3,600 characters — straddles Sonnet 5's 1,024-token minimum, below which the
   API reports `cache_creation_input_tokens: 0` silently rather than erroring. If it is
   zero, either the cached prefix has to carry more or `cache_control` comes off.

Then, in the dashboard: toggle `Org` and `Surface` **Active** under Usage → Metadata Keys,
and confirm a chat turn appears as one run with two calls rather than two runs.

## Out of scope

- **The MCP server.** Its own spec. This reserves `surface: 'mcp'` and nothing else.
- **The effort sweep.** Unblocked by this work but not part of it. `schemas.test.ts` pins
  every path to `'high'` deliberately; raising any of them happens against measured data,
  in its own change.
- **Per-profile attribution.** Org-level is the question being asked. Adding
  `X-Majordomo-User-Id` later is a one-line change to `majordomoHeaders` and its callers.
- **`X-Majordomo-Span-Path`.** Two sibling calls need no hierarchy. Relevant only if the
  MCP server fans out.
- **Cost display inside the app.** Majordomo's dashboard is the surface. Nothing here reads
  spend back.
