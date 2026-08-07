# MCP Server Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a founder contribute playbooks and manage company context from their own Claude session, over an in-app HTTP route that reuses the functions the web UI calls.

**Architecture:** A stateless `app/api/mcp/route.ts` authenticates a bearer token to a profile, then builds a handler whose tool closures capture that identity. Tools are thin wrappers — reads reuse `lib/retrieval/*` unchanged, writes go through a new `lib/contribute/write.ts` extracted from the existing server actions. The service-role client is used throughout, so two correctness predicates live in `lib/mcp/scope.ts` and are pinned by tests rather than by RLS.

**Tech Stack:** Next.js 16 App Router, `mcp-handler` ^2, `@modelcontextprotocol/server` ^2, zod ^4.4.3, Supabase, Vitest 3 (`environment: 'node'`).

**Spec:** `docs/superpowers/specs/2026-08-07-mcp-server-design.md`

**Deployment:** `https://gtm-in-a-box-qgv7.vercel.app` (live, confirmed 2026-08-07).

## Global Constraints

- **Tools use the service-role client and RLS is bypassed.** Never write, in code or docs, that these tools are "protected by RLS". The guarantee is `lib/mcp/scope.ts` plus its tests.
- **No tool composes a raw Supabase query.** Reads go through `lib/retrieval/*` or `lib/mcp/scope.ts`; writes go through `lib/contribute/write.ts`.
- **`lib/contribute/write.ts` must NOT be a `'use server'` module** — every export of one is a public, directly-callable endpoint taking caller-supplied arguments.
- **`lib/contribute/write.ts` must NOT import `next/cache`.** `revalidatePath` stays in each caller.
- **The extracted write path never decides `status` for itself.** It takes a `PlaybookStatus` and applies it. Only the Tier 2 publish tool may compute a promoted status.
- **An MCP-created playbook is never born published.** `create_draft_playbook` passes `'needs_review'` unconditionally.
- Token prefix is exactly `pbk_`. Store only the SHA-256 hash.
- `inputSchema` in `mcp-handler` v2 takes a **full zod object** (`z.object({...})`), not a raw shape. Register with `server.registerTool`, not the deprecated `server.tool`.
- Run `npx tsc --noEmit` and `npm test` before every commit. `npm run lint` fails on a missing `eslint` binary — pre-existing, ignore it.
- Every commit must leave the tree compiling.
- SQL migrations are applied by hand by Rayyan. Never attempt to run them.

---

### Task 1: Proxy exclusion, token table, and token crypto

Without the proxy change nothing else can be tested end to end, so it comes first.

**Files:**
- Modify: `proxy.ts:43`
- Create: `supabase/migrations/2026-08-07-api-tokens.sql`
- Create: `lib/mcp/token.ts`
- Create: `lib/mcp/__tests__/token.test.ts`

**Interfaces:**
- Produces: `TOKEN_PREFIX`, `generateApiToken(): { token: string; hash: string }`, `hashApiToken(token: string): string | null`. Task 2 consumes `hashApiToken`.

- [ ] **Step 1: Exclude `/api/mcp` from the proxy**

`proxy.ts:29-31` returns 401 for any `/api/*` request without a Supabase **cookie** session. MCP clients authenticate with a bearer token and have no cookie, so every request would be rejected before reaching the route. Verified against the live deployment: `GET /api/mcp` already returns 401 rather than 404.

Change the matcher at `proxy.ts:43` from:

```ts
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg)$).*)'],
```

to:

```ts
  // /api/mcp is excluded deliberately: it authenticates with a bearer token
  // rather than a Supabase cookie, so the check above would reject every MCP
  // request. Excluding it in the matcher rather than early-returning inside
  // proxy() also skips a pointless auth.getUser() round trip per call.
  //
  // This moves ALL authentication for that route onto the route itself. The
  // "no bearer -> 401" test in Task 2 is therefore load-bearing, not a
  // formality.
  matcher: ['/((?!api/mcp|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg)$).*)'],
```

- [ ] **Step 2: Write the migration**

Create `supabase/migrations/2026-08-07-api-tokens.sql`:

```sql
-- Bearer tokens for the MCP server. These are an IDENTITY, not a security
-- boundary: a contribution needs an author and context needs a company, and
-- without a per-founder token both would depend on the calling agent honestly
-- reporting who it is.
create table api_tokens (
  id           uuid primary key default gen_random_uuid(),
  profile_id   uuid not null references profiles(id) on delete cascade,
  -- SHA-256 of the token. The token itself is shown once at mint time and is
  -- unrecoverable afterwards.
  token_hash   text unique not null,
  label        text not null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);
create index api_tokens_profile_idx on api_tokens (profile_id);

alter table api_tokens enable row level security;

-- Verification runs on the service client, before any identity exists, so it
-- does not go through this policy. It exists so a future UI can list a
-- founder's own tokens. Deliberately select-only: revocation is a delete, and
-- until there is a UI for it that happens through the service client.
create policy own_api_tokens on api_tokens for select to authenticated
  using (profile_id = auth.uid());
```

- [ ] **Step 3: Write the failing tests**

Create `lib/mcp/__tests__/token.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { TOKEN_PREFIX, generateApiToken, hashApiToken } from '@/lib/mcp/token'

describe('generateApiToken', () => {
  it('prefixes the token so it is recognisable and greppable', () => {
    expect(generateApiToken().token.startsWith(TOKEN_PREFIX)).toBe(true)
  })

  it('never returns the same token twice', () => {
    const seen = new Set(Array.from({ length: 50 }, () => generateApiToken().token))
    expect(seen.size).toBe(50)
  })

  it('returns a hash that matches hashing the token', () => {
    const { token, hash } = generateApiToken()
    expect(hashApiToken(token)).toBe(hash)
  })

  it('does not leak the token into its own hash', () => {
    const { token, hash } = generateApiToken()
    expect(hash).not.toContain(token.slice(TOKEN_PREFIX.length))
  })
})

describe('hashApiToken', () => {
  // Rejecting on prefix means a pasted Supabase session JWT costs no database
  // work at all.
  it('rejects anything without the prefix before hashing', () => {
    expect(hashApiToken('eyJhbGciOiJIUzI1NiJ9.abc.def')).toBeNull()
    expect(hashApiToken('')).toBeNull()
    expect(hashApiToken('pbk')).toBeNull()
  })

  it('is stable for the same token', () => {
    const { token } = generateApiToken()
    expect(hashApiToken(token)).toBe(hashApiToken(token))
  })

  it('produces a 64-character hex digest', () => {
    const { token } = generateApiToken()
    expect(hashApiToken(token)).toMatch(/^[0-9a-f]{64}$/)
  })
})
```

- [ ] **Step 4: Run the tests to verify they fail**

Run: `npx vitest run lib/mcp/__tests__/token.test.ts`
Expected: FAIL — cannot resolve `@/lib/mcp/token`.

- [ ] **Step 5: Implement**

Create `lib/mcp/token.ts`:

```ts
import { createHash, randomBytes } from 'node:crypto'

/** Deliberately distinctive: verification rejects on this before touching the
 *  database, and secret scanners can grep for it. */
export const TOKEN_PREFIX = 'pbk_'

export function generateApiToken(): { token: string; hash: string } {
  const token = TOKEN_PREFIX + randomBytes(32).toString('base64url')
  return { token, hash: createHash('sha256').update(token).digest('hex') }
}

/** Null for anything that is not shaped like one of our tokens, so a pasted
 *  session JWT costs no lookup. */
export function hashApiToken(token: string): string | null {
  if (!token.startsWith(TOKEN_PREFIX) || token.length <= TOKEN_PREFIX.length) return null
  return createHash('sha256').update(token).digest('hex')
}
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx vitest run lib/mcp/__tests__/token.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 7: Typecheck, full suite, commit**

```bash
npx tsc --noEmit && npm test
git add proxy.ts supabase/migrations/2026-08-07-api-tokens.sql lib/mcp/token.ts lib/mcp/__tests__/token.test.ts
git commit -m "feat: api_tokens table and MCP token crypto"
```

- [ ] **Step 8: Report the migration to Rayyan**

Report that `supabase/migrations/2026-08-07-api-tokens.sql` needs applying before Task 2 can be verified against a real database. Do not attempt to apply it.

---

### Task 2: Identity, the route, `whoami`, and the mint script (GATE)

The vertical slice. Ends with a real Claude session connected end to end — do not add more tools before that works.

**Files:**
- Create: `lib/mcp/identity.ts`
- Create: `app/api/mcp/route.ts`
- Create: `scripts/mint-token.ts`
- Create: `app/api/mcp/__tests__/auth.test.ts`
- Modify: `package.json` (dependencies and one script)

**Interfaces:**
- Consumes: `hashApiToken`, `generateApiToken` from Task 1.
- Produces: `type WriteIdentity = { profileId: string; orgId: string; displayName: string; email: string | null }`; `resolveIdentity(bearer: string | null): Promise<WriteIdentity | null>`. Tasks 3–7 consume both.

- [ ] **Step 1: Install the dependencies**

```bash
npm install mcp-handler@^2 @modelcontextprotocol/server@^2
```

zod ^4.4.3 is already present and satisfies the ^4 requirement.

- [ ] **Step 2: Write the identity resolver**

Create `lib/mcp/identity.ts`:

```ts
import { createServiceClient } from '@/lib/supabase/service'
import { hashApiToken } from './token'

/** `profileId` is also the auth user id — profiles.id references
 *  auth.users(id) — so it is what preparePlaybook receives as `createdBy`.
 *  One name for one value, everywhere. */
export type WriteIdentity = {
  profileId: string
  orgId: string
  displayName: string
  email: string | null
}

/**
 * Bearer string to identity, or null. The service client is used because at
 * this point no identity exists yet; this is the only place in the auth path
 * that touches it, and it reads no user content.
 */
export async function resolveIdentity(bearer: string | null): Promise<WriteIdentity | null> {
  if (!bearer?.startsWith('Bearer ')) return null
  const hash = hashApiToken(bearer.slice('Bearer '.length).trim())
  if (!hash) return null

  const db = createServiceClient()
  const { data: token } = await db
    .from('api_tokens')
    .select('id, profile_id')
    .eq('token_hash', hash)
    .maybeSingle()
  if (!token) return null

  const { data: profile } = await db
    .from('profiles')
    .select('id, org_id, full_name, email')
    .eq('id', token.profile_id as string)
    .maybeSingle()
  if (!profile) return null

  // Best-effort: a failed write here must never fail authentication.
  void db
    .from('api_tokens')
    .update({ last_used_at: new Date().toISOString() })
    .eq('id', token.id as string)
    .then(undefined, () => {})

  // Sign-up stores '' rather than null when the name is skipped, so fall back
  // on empty-after-trim, not merely on null — the same rule submitPlaybook
  // uses, or the contribution renders as "Unknown".
  const trimmed = (profile.full_name as string | null)?.trim()
  return {
    profileId: profile.id as string,
    orgId: profile.org_id as string,
    displayName: trimmed && trimmed.length > 0 ? trimmed : (profile.email as string),
    email: (profile.email as string | null) ?? null,
  }
}
```

- [ ] **Step 3: Write the route with `whoami` only**

Create `app/api/mcp/route.ts`:

```ts
import { createMcpHandler } from 'mcp-handler'
import { z } from 'zod'
import { NextResponse } from 'next/server'
import { resolveIdentity } from '@/lib/mcp/identity'

// The longest any single tool should need. Read tools are fast; the write
// tools added later do a handful of round trips.
export const maxDuration = 120

async function handleMcp(request: Request): Promise<Response> {
  // Authenticate FIRST, then build a handler whose tools close over the
  // identity. There is no session state between requests, and this is what
  // makes it structurally impossible for a tool to run without an identity.
  //
  // proxy.ts deliberately does not cover this route (bearer, not cookie), so
  // this check is the only authentication there is.
  const identity = await resolveIdentity(request.headers.get('authorization'))
  if (!identity) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const handler = createMcpHandler((server) => {
    server.registerTool(
      'whoami',
      {
        title: 'Who am I',
        description:
          'Returns the founder and company this token acts as. Call this first to ' +
          'verify the connection: it distinguishes an unreachable server from a bad token.',
        inputSchema: z.object({}),
      },
      async () => ({
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              name: identity.displayName,
              email: identity.email,
              orgId: identity.orgId,
            }),
          },
        ],
      }),
    )
  })

  return handler(request)
}

// The streamable HTTP transport uses all three verbs.
export { handleMcp as GET, handleMcp as POST, handleMcp as DELETE }
```

- [ ] **Step 4: Write the auth test**

Create `app/api/mcp/__tests__/auth.test.ts`. This test is load-bearing: with the proxy excluded from this path, it is the only thing standing between an anonymous request and the tools.

```ts
import { describe, expect, it, vi, beforeEach } from 'vitest'

const resolveIdentity = vi.fn()
vi.mock('@/lib/mcp/identity', () => ({ resolveIdentity }))

const { POST } = await import('@/app/api/mcp/route')

describe('POST /api/mcp', () => {
  beforeEach(() => {
    resolveIdentity.mockReset()
  })

  it('rejects a request with no authorization header', async () => {
    resolveIdentity.mockResolvedValue(null)
    const res = await POST(new Request('https://x/api/mcp', { method: 'POST' }))
    expect(res.status).toBe(401)
  })

  it('rejects a token that resolves to nobody', async () => {
    resolveIdentity.mockResolvedValue(null)
    const res = await POST(
      new Request('https://x/api/mcp', {
        method: 'POST',
        headers: { authorization: 'Bearer pbk_nope' },
      }),
    )
    expect(res.status).toBe(401)
  })

  it('does not reject a resolved identity with 401', async () => {
    resolveIdentity.mockResolvedValue({
      profileId: 'p1', orgId: 'o1', displayName: 'Test', email: 't@example.com',
    })
    const res = await POST(
      new Request('https://x/api/mcp', {
        method: 'POST',
        headers: { authorization: 'Bearer pbk_good', 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
    )
    expect(res.status).not.toBe(401)
  })
})
```

- [ ] **Step 5: Run the tests**

Run: `npx vitest run lib/mcp app/api/mcp`
Expected: PASS.

- [ ] **Step 6: Write the mint script**

Create `scripts/mint-token.ts`. It calls the same `generateApiToken` the server verifies against, so the prefix and hash algorithm can never drift between them:

```ts
import { createServiceClient } from '@/lib/supabase/service'
import { generateApiToken } from '@/lib/mcp/token'

const [email, label] = process.argv.slice(2)
if (!email || !label) {
  console.error('usage: npm run mint-token -- <email> "<label>"')
  process.exit(1)
}

const db = createServiceClient()
const { data: profile } = await db
  .from('profiles').select('id, full_name').eq('email', email).maybeSingle()
if (!profile) {
  console.error(`No profile with email ${email}`)
  process.exit(1)
}

const { token, hash } = generateApiToken()
const { error } = await db
  .from('api_tokens')
  .insert({ profile_id: profile.id, token_hash: hash, label })
if (error) {
  console.error(`Could not mint: ${error.message}`)
  process.exit(1)
}

console.log(`Token for ${email} (${label}):\n\n  ${token}\n`)
console.log('This is shown once and cannot be recovered. Store it now.')
console.log('To revoke, delete the row from api_tokens.')
```

Add to `package.json` scripts:

```json
    "mint-token": "tsx scripts/mint-token.ts",
```

Note `scripts/import.ts` already runs under `tsx` and imports `createServiceClient`, which is why that module deliberately avoids `import 'server-only'` — the same reason applies here.

- [ ] **Step 7: Typecheck, full suite, commit**

```bash
npx tsc --noEmit && npm test
git add lib/mcp/identity.ts app/api/mcp scripts/mint-token.ts package.json package-lock.json
git commit -m "feat: MCP route with bearer auth and whoami"
```

- [ ] **Step 8: GATE — connect a real Claude session**

This is a hand-off to Rayyan, not something to attempt. Report these instructions and **stop until he confirms `whoami` returns his name**:

1. Apply `supabase/migrations/2026-08-07-api-tokens.sql` if not already applied.
2. Mint a token: `npm run mint-token -- <his email> "Claude Code"`
3. Deploy, so the proxy change and the route are live.
4. Connect:
   ```bash
   claude mcp add --transport http gtm \
     "https://gtm-in-a-box-qgv7.vercel.app/api/mcp" \
     --header "Authorization: Bearer <token>"
   ```
5. Ask Claude to call `whoami`.

If it returns 401, the proxy exclusion did not deploy. If it cannot connect at all, the route is not reachable. Those two failures look identical from the client, which is why `whoami` exists.

**Do not build Tasks 3–7 until this returns his name.** Every later task rests on this exact path working.

---

### Task 3: The two predicates, and their tests

The spec calls these the guarantee, so they are written before any tool uses them.

**Files:**
- Create: `lib/mcp/scope.ts`
- Create: `lib/mcp/__tests__/scope.test.ts`

**Interfaces:**
- Produces: `getMyDrafts(db, profileId)`, `getOrgContext(db, orgId)`, `addOrgContext(db, orgId, doc)`, `removeOrgContext(db, orgId, docId)`. Tasks 4 and 7 consume these.

- [ ] **Step 1: Write the failing tests**

Create `lib/mcp/__tests__/scope.test.ts`. These use a hand-rolled fake client that records the filters applied, because the point is to prove the filter is *there* — a mock that ignored filters would pass regardless of whether the code scoped anything.

```ts
import { describe, expect, it } from 'vitest'
import { getMyDrafts, getOrgContext, removeOrgContext } from '@/lib/mcp/scope'

/** Records every .eq() so a test can assert the scoping filter was applied.
 *  Returns `rows` regardless — the assertion is on the filters, not the data. */
function fakeDb(rows: unknown[] = [], opts: { deleted?: unknown[] } = {}) {
  const eqs: [string, unknown][] = []
  const builder: Record<string, unknown> = {
    select: () => builder,
    insert: () => builder,
    delete: () => builder,
    order: () => builder,
    eq: (col: string, val: unknown) => {
      eqs.push([col, val])
      return builder
    },
    then: (resolve: (v: unknown) => unknown) =>
      resolve({ data: opts.deleted ?? rows, error: null }),
  }
  return {
    eqs,
    db: { from: () => builder } as never,
  }
}

describe('getMyDrafts', () => {
  it('filters to the calling founder — this is the whole guarantee', async () => {
    const { db, eqs } = fakeDb([])
    await getMyDrafts(db, 'profile-a')
    expect(eqs).toContainEqual(['created_by', 'profile-a'])
  })

  it('filters to drafts, so published rows never arrive here', async () => {
    const { db, eqs } = fakeDb([])
    await getMyDrafts(db, 'profile-a')
    expect(eqs).toContainEqual(['status', 'needs_review'])
  })
})

describe('getOrgContext', () => {
  it('filters to the calling org — one founder must never read another\'s context', async () => {
    const { db, eqs } = fakeDb([])
    await getOrgContext(db, 'org-a')
    expect(eqs).toContainEqual(['org_id', 'org-a'])
  })
})

describe('removeOrgContext', () => {
  it('scopes the delete by org as well as id', async () => {
    const { db, eqs } = fakeDb([], { deleted: [{ id: 'doc-1' }] })
    await removeOrgContext(db, 'org-a', 'doc-1')
    expect(eqs).toContainEqual(['org_id', 'org-a'])
    expect(eqs).toContainEqual(['id', 'doc-1'])
  })

  // Under any client a DELETE matching no row returns success with zero rows
  // rather than erroring, so reporting success without checking would tell a
  // founder a document was removed when it is still there.
  it('reports not-found when the delete matched nothing', async () => {
    const { db } = fakeDb([], { deleted: [] })
    const result = await removeOrgContext(db, 'org-a', 'doc-1')
    expect(result.ok).toBe(false)
  })

  it('reports success when a row was actually deleted', async () => {
    const { db } = fakeDb([], { deleted: [{ id: 'doc-1' }] })
    const result = await removeOrgContext(db, 'org-a', 'doc-1')
    expect(result.ok).toBe(true)
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run lib/mcp/__tests__/scope.test.ts`
Expected: FAIL — cannot resolve `@/lib/mcp/scope`.

- [ ] **Step 3: Implement**

Create `lib/mcp/scope.ts`. Read the existing `org_context_docs` columns in `supabase/schema.sql:182` before writing the insert, and use exactly those.

```ts
import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * The two correctness predicates for the MCP server, and nothing else.
 *
 * MCP tools run on the service-role client, which bypasses RLS entirely.
 * These filters are therefore the whole guarantee, not a second opinion on
 * top of a database policy. Do not inline either of them into a tool.
 *
 * Neither is about secrecy. Drafts carry [NEED FROM YOU] markers and
 * model-guessed fields, so leaking them into shared reads fills every
 * founder's library with everyone else's unfinished work. Context docs feed
 * every brief, chat turn and suggestion, so crossing them between orgs
 * produces briefs that advise a company using someone else's positioning.
 */

/** Drafts are visible to their author alone. */
export async function getMyDrafts(db: SupabaseClient, profileId: string) {
  const { data, error } = await db
    .from('playbooks')
    .select('id, one_sentence, jtbd_id, confidence, created_at')
    .eq('created_by', profileId)
    .eq('status', 'needs_review')
    .order('created_at', { ascending: false })
  if (error) throw new Error(`Could not read your drafts: ${error.message}`)
  return data ?? []
}

/** Context belongs to one org. */
export async function getOrgContext(db: SupabaseClient, orgId: string) {
  const { data, error } = await db
    .from('org_context_docs')
    .select('id, label, created_at')
    .eq('org_id', orgId)
    .order('created_at', { ascending: false })
  if (error) throw new Error(`Could not read your company context: ${error.message}`)
  return data ?? []
}

export async function addOrgContext(
  db: SupabaseClient,
  orgId: string,
  doc: { label: string; extractedText: string },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { data, error } = await db
    .from('org_context_docs')
    .insert({ org_id: orgId, label: doc.label, extracted_text: doc.extractedText })
    .select('id')
    .single()
  if (error || !data) return { ok: false, error: error?.message ?? 'Could not file that document.' }
  return { ok: true, id: data.id as string }
}

export async function removeOrgContext(
  db: SupabaseClient,
  orgId: string,
  docId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  // .select('id') is what makes the zero-rows case detectable — see the test.
  const { data, error } = await db
    .from('org_context_docs')
    .delete()
    .eq('id', docId)
    .eq('org_id', orgId)
    .select('id')
  if (error) return { ok: false, error: error.message }
  if (!data || data.length === 0) return { ok: false, error: 'No such document.' }
  return { ok: true }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run lib/mcp/__tests__/scope.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 5: Typecheck, full suite, commit**

```bash
npx tsc --noEmit && npm test
git add lib/mcp/scope.ts lib/mcp/__tests__/scope.test.ts
git commit -m "feat: MCP scoping predicates"
```

---

### Task 4: Read tools

**Files:**
- Modify: `app/api/mcp/route.ts`

**Interfaces:**
- Consumes: `getMyDrafts`, `getOrgContext` from Task 3; `getJtbdList`, `getPlaybooksForJtbd` from `lib/retrieval/jtbd.ts`; `getPlaybookSearchIndex`, `searchLibrary` from `lib/retrieval/search.ts`.

- [ ] **Step 1: Read the retrieval signatures you are about to wrap**

Run: `rg -n "export (async )?function" lib/retrieval/jtbd.ts lib/retrieval/search.ts`

Use their exact parameter order. Each already takes an injected `SupabaseClient` first, so they take the service client unchanged. Do not modify them.

- [ ] **Step 2: Add a service client to the route**

In `app/api/mcp/route.ts`, after the identity check:

```ts
  const db = createServiceClient()
```

with `import { createServiceClient } from '@/lib/supabase/service'`.

- [ ] **Step 3: Register the five read tools**

Add inside the `createMcpHandler` callback. Descriptions are prompt, not documentation — they carry consequences and editorial norms, because a Claude session working through MCP reads nothing else about what a good playbook is.

```ts
    server.registerTool(
      'list_jtbds',
      {
        title: 'List categories',
        description:
          'Lists the published categories (jobs to be done) a playbook can be filed ' +
          'under. Call this before creating a playbook — jtbd_id must be one of these, ' +
          'and a category that is merely proposed is not a valid home.',
        inputSchema: z.object({}),
      },
      async () => ({
        content: [{ type: 'text', text: JSON.stringify(await getJtbdList(db)) }],
      }),
    )

    server.registerTool(
      'search_playbooks',
      {
        title: 'Search playbooks',
        description:
          'Full-text search across published playbooks in the shared library. Returns ' +
          'summaries; call get_playbook for the full detail of one. Drafts are never ' +
          'returned, including your own — use list_my_drafts for those.',
        inputSchema: z.object({
          query: z.string().min(2).describe('What you are looking for.'),
        }),
      },
      async ({ query }) => {
        const index = await getPlaybookSearchIndex(db)
        return { content: [{ type: 'text', text: JSON.stringify(searchLibrary(index, query)) }] }
      },
    )

    server.registerTool(
      'get_playbook',
      {
        title: 'Get playbooks for a category',
        description:
          'Returns the full published playbooks filed under one category, with their ' +
          'motions and assets.',
        inputSchema: z.object({
          jtbdId: z.string().uuid().describe('A category id from list_jtbds.'),
        }),
      },
      async ({ jtbdId }) => ({
        content: [{ type: 'text', text: JSON.stringify(await getPlaybooksForJtbd(db, jtbdId)) }],
      }),
    )

    server.registerTool(
      'list_my_drafts',
      {
        title: 'List my drafts',
        description:
          'Your unfinished playbooks — visible only to you until published. A draft ' +
          'still carrying [NEED FROM YOU] markers cannot be published.',
        inputSchema: z.object({}),
      },
      async () => ({
        content: [{ type: 'text', text: JSON.stringify(await getMyDrafts(db, identity.profileId)) }],
      }),
    )

    server.registerTool(
      'get_org_context',
      {
        title: 'Get company context',
        description:
          'Lists the documents filed as context about your company. These are injected ' +
          'into every brief, chat answer and suggestion your workspace generates.',
        inputSchema: z.object({}),
      },
      async () => ({
        content: [{ type: 'text', text: JSON.stringify(await getOrgContext(db, identity.orgId)) }],
      }),
    )
```

- [ ] **Step 4: Verify search returns no drafts**

Run: `rg -n "status" lib/retrieval/search.ts lib/retrieval/jtbd.ts | rg -i "published|needs_review"`
Expected: the published filter is present in the retrieval layer. If it is **not**, stop and report — `search_playbooks` would return every founder's unfinished drafts, which is the exact failure the spec's first predicate exists to prevent.

- [ ] **Step 5: Typecheck, full suite, commit**

```bash
npx tsc --noEmit && npm test
git add app/api/mcp/route.ts
git commit -m "feat: MCP read tools"
```

---

### Task 5: Extract the playbook write path

Pure refactor. **No behaviour change on the web.** The MCP tools land in Task 6.

**Files:**
- Create: `lib/contribute/write.ts`
- Modify: `app/(app)/contribute/actions.ts:33-145` (`submitPlaybook`) and `162-356` (`updateDraftPlaybook`)

**Interfaces:**
- Consumes: `WriteIdentity` from Task 2; `preparePlaybook`, `PlaybookFormInput` from `lib/contribute/playbook-form.ts`; `resolveContributorId`, `deleteOrphanedPlaybook` from `lib/contribute/contributor.ts`.
- Produces: `createPlaybook(db, identity, input, status)` and `updatePlaybook(db, identity, playbookId, input, status)`, both returning `{ ok: true; playbookId: string } | { ok: false; error: string }`. Task 6 consumes both.

- [ ] **Step 1: Read the two actions in full**

Run: `sed -n '33,356p' "app/(app)/contribute/actions.ts"`

Everything between parsing and returning moves across unchanged: the org-slug-to-company match (only set when a row genuinely exists, or the FK fails for every real contribution), the display-name fallback, `resolveContributorId`, the published-category check, and the orphan cleanup that deletes the parent playbook when a motions or assets insert fails.

- [ ] **Step 2: Create `lib/contribute/write.ts`**

Three constraints, each load-bearing:

- **No `'use server'` directive.** Every export of such a module is a public, directly-callable endpoint — `createPlaybook` published that way would be an unauthenticated write taking a caller-supplied identity.
- **No `next/cache` import.** `revalidatePath` stays in the callers.
- **`status` is a parameter. This function never computes it.** See Task 6 for why.

```ts
import type { SupabaseClient } from '@supabase/supabase-js'
import { preparePlaybook, type PlaybookFormInput } from './playbook-form'
import { deleteOrphanedPlaybook, resolveContributorId } from './contributor'
import type { PlaybookStatus } from '@/lib/types'
import type { WriteIdentity } from '@/lib/mcp/identity'

export type WriteResult =
  | { ok: true; playbookId: string }
  | { ok: false; error: string }

/**
 * The shared playbook write path, called by both the contribute server action
 * and the MCP tools.
 *
 * `status` is supplied by the caller and applied as given. This function must
 * never derive it from the content: the Tier 1 MCP update tool and the Tier 2
 * publish tool differ ONLY in the status they pass, so a status computed here
 * would let the ungated tool publish. See the spec's "Status is the caller's
 * decision" section.
 */
export async function createPlaybook(
  db: SupabaseClient,
  identity: WriteIdentity,
  input: PlaybookFormInput,
  status: PlaybookStatus,
): Promise<WriteResult> {
  // ... the body of submitPlaybook from the org-slug lookup through the
  // assets insert, with `supabase` replaced by `db`, `user.id` by
  // `identity.profileId`, and the ActionState returns replaced by WriteResult.
}

export async function updatePlaybook(
  db: SupabaseClient,
  identity: WriteIdentity,
  playbookId: string,
  input: PlaybookFormInput,
  status: PlaybookStatus,
): Promise<WriteResult> {
  // ... the body of updateDraftPlaybook, likewise. Keep the deliberate
  // ownership behaviour: a draft that does not exist, one belonging to
  // someone else, and one no longer in needs_review all return the SAME
  // DRAFT_NOT_FOUND message, so this never confirms which case it is.
}
```

Move `DRAFT_NOT_FOUND` here and re-export it for the action, so both paths use one string.

- [ ] **Step 3: Rewire the two server actions**

Each keeps its `useActionState` signature, its `parsePlaybookForm` call, its `ActionState` mapping, and its `revalidatePath` calls in exactly their current positions — including the comment explaining why revalidation sits outside the try/catch. Only the middle is replaced by a call to the new function.

`submitPlaybook` continues to pass `'published'`. `updateDraftPlaybook` continues to compute status from `hasPlaceholder` and `normalizeConfidence` exactly as it does today, and passes the result — so web behaviour is byte-for-byte unchanged.

- [ ] **Step 4: Verify no behaviour drifted**

Run: `npx tsc --noEmit && npm test`

Then diff the actions against their previous state and confirm every remaining line is either a call into `write.ts`, form parsing, `ActionState` mapping, or `revalidatePath`:

```bash
git diff "app/(app)/contribute/actions.ts"
```

Expected: a large deletion and a small call. If any *new* logic appeared in the action, it belongs in `write.ts`.

- [ ] **Step 5: Commit**

```bash
npx tsc --noEmit && npm test
git add lib/contribute/write.ts "app/(app)/contribute/actions.ts"
git commit -m "refactor: extract the playbook write path for reuse"
```

---

### Task 6: Confirm gate and playbook write tools

**Files:**
- Create: `lib/mcp/confirm.ts`
- Create: `lib/mcp/__tests__/confirm.test.ts`
- Modify: `app/api/mcp/route.ts`
- Create: `app/api/mcp/__tests__/tier2-gate.test.ts`

**Interfaces:**
- Consumes: `createPlaybook`, `updatePlaybook` from Task 5.
- Produces: `assertConfirmed(input, summary)`.

- [ ] **Step 1: Write `assertConfirmed` and its tests**

`lib/mcp/confirm.ts`:

```ts
/**
 * The gate on irreversible tools. Enforced here rather than by prompt
 * instructions, which models route around.
 *
 * The error message is the UX: it tells the model exactly what to do next, so
 * a well-behaved agent surfaces the summary to its human and retries. The
 * rejection is a speed bump, not a dead end.
 */
export function assertConfirmed(input: { confirm?: boolean }, summary: string): void {
  if (input.confirm !== true) {
    throw new Error(
      `Not confirmed: this would ${summary}. Show the user exactly what will happen and ` +
      `get their explicit go-ahead, then call this tool again with confirm: true.`,
    )
  }
}
```

`lib/mcp/__tests__/confirm.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { assertConfirmed } from '@/lib/mcp/confirm'

describe('assertConfirmed', () => {
  it('passes on literal true', () => {
    expect(() => assertConfirmed({ confirm: true }, 'do the thing')).not.toThrow()
  })

  it('throws when the field is absent', () => {
    expect(() => assertConfirmed({}, 'do the thing')).toThrow(/Not confirmed/)
  })

  it('throws on false', () => {
    expect(() => assertConfirmed({ confirm: false }, 'do the thing')).toThrow(/Not confirmed/)
  })

  // The field is optional in the schema so the model can make a first
  // exploratory call, but only literal true may pass.
  it('rejects truthy non-true values', () => {
    expect(() => assertConfirmed({ confirm: 'yes' as never }, 'x')).toThrow(/Not confirmed/)
    expect(() => assertConfirmed({ confirm: 1 as never }, 'x')).toThrow(/Not confirmed/)
  })

  it('puts the summary in the message so the agent can relay it', () => {
    expect(() => assertConfirmed({}, 'publish "How we hire" to the shared library'))
      .toThrow(/publish "How we hire" to the shared library/)
  })
})
```

- [ ] **Step 2: Run those tests**

Run: `npx vitest run lib/mcp/__tests__/confirm.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 3: Register the four playbook write tools**

Two Tier 1, two Tier 2. Build the `PlaybookFormInput` from zod-validated arguments; check `lib/contribute/playbook-form.ts:12` for the exact field set and mirror it, so a tool cannot write a row the manual editor could not have.

The critical part — `update_draft_playbook` passes `'needs_review'` unconditionally:

```ts
    server.registerTool(
      'update_draft_playbook',
      {
        title: 'Update a draft',
        description:
          'Revises one of your drafts. The draft stays a draft: this tool cannot ' +
          'publish, however complete the content becomes. Use publish_playbook for that.',
        inputSchema: z.object({ playbookId: z.string().uuid(), /* ...fields... */ }),
      },
      async (args) => {
        const result = await updatePlaybook(
          db, identity, args.playbookId, toFormInput(args),
          // Never derived from the content. This tool is ungated, so a status
          // computed from cleared markers would let it publish and make the
          // Tier 2 gate decorative.
          'needs_review',
        )
        if (!result.ok) throw new Error(result.error)
        return { content: [{ type: 'text', text: JSON.stringify({ playbookId: result.playbookId }) }] }
      },
    )
```

and `publish_playbook`, the only caller allowed to promote:

```ts
    server.registerTool(
      'publish_playbook',
      {
        title: 'Publish a draft',
        description:
          'Publishes one of your drafts into the shared library, where every founder ' +
          'reads it. Refuses while any [NEED FROM YOU] marker remains. Requires confirm: true.',
        inputSchema: z.object({
          playbookId: z.string().uuid(),
          confirm: z.boolean().optional(),
        }),
      },
      async (args) => {
        assertConfirmed(
          args,
          'publish this draft into the shared library, where every founder reads it',
        )

        // Read the caller's own draft. Scoped by created_by AND status for the
        // same reason getMyDrafts is: the service client applies no policy, so
        // an id-only lookup would publish someone else's draft.
        const { data: draft } = await db
          .from('playbooks')
          .select('*')
          .eq('id', args.playbookId)
          .eq('created_by', identity.profileId)
          .eq('status', 'needs_review')
          .maybeSingle()
        // One message for "no such draft", "not yours" and "already published",
        // matching updateDraftPlaybook — this never confirms which case it is.
        if (!draft) throw new Error('Could not find that draft.')

        // The same rule the web form applies, so a draft cannot be published in
        // a shape a typed contribution could not reach.
        const marked = Object.entries(draft)
          .filter(([, v]) => typeof v === 'string' && hasPlaceholder(v))
          .map(([k]) => k)
        if (marked.length > 0) {
          throw new Error(
            `This draft still needs: ${marked.join(', ')}. Fill those in with ` +
            `update_draft_playbook, then publish.`,
          )
        }

        const result = await updatePlaybook(
          db,
          identity,
          args.playbookId,
          toFormInput(draft),
          // The ONLY place in the MCP surface that may promote a row.
          'published',
        )
        if (!result.ok) throw new Error(result.error)
        return {
          content: [{ type: 'text', text: JSON.stringify({ published: result.playbookId }) }],
        }
      },
    )
```

`create_draft_playbook` is Tier 1 and passes `'needs_review'` unconditionally. `discard_draft` is Tier 2 with the summary `discard this draft permanently`.

- [ ] **Step 4: Write the Tier 2 gate test**

Create `app/api/mcp/__tests__/tier2-gate.test.ts`. Table-driven, driving the real route, with the write modules mocked so it can assert the mutation **was never called** — not merely that an error came back.

```ts
const TIER_2: [string, Record<string, unknown>, string][] = [
  ['publish_playbook', { playbookId: '11111111-1111-1111-1111-111111111111' },
   'publish this draft into the shared library'],
  ['discard_draft', { playbookId: '11111111-1111-1111-1111-111111111111' },
   'discard this draft permanently'],
  ['add_org_context', { label: 'x', text: 'y' }, 're-sent'],
  ['remove_org_context', { docId: '11111111-1111-1111-1111-111111111111' }, 'remove'],
  // Arguments valid in every respect EXCEPT the missing confirm: true, so the
  // gate is the only thing that can reject them.
]
```

For each row: call the tool, assert it errored, assert the error text contains that row's summary fragment (so a pass cannot come from an unrelated error such as an unknown tool name), and assert the corresponding mocked mutation has zero calls.

- [ ] **Step 5: Write the "update cannot publish" test**

In the same file. This is the test for the hole the spec identified, and it fails if anyone later moves the status decision back inside `write.ts`:

```ts
it('update_draft_playbook cannot publish, however complete the content is', async () => {
  // Every marker cleared and a confident confidence — the exact shape that
  // publishes through the web form.
  await callTool('update_draft_playbook', completeDraftArgs)
  expect(updatePlaybook).toHaveBeenCalledWith(
    expect.anything(), expect.anything(), expect.anything(), expect.anything(),
    'needs_review',
  )
})
```

- [ ] **Step 6: Typecheck, full suite, commit**

```bash
npx tsc --noEmit && npm test
git add lib/mcp/confirm.ts lib/mcp/__tests__/confirm.test.ts app/api/mcp
git commit -m "feat: confirm gate and MCP playbook write tools"
```

---

### Task 7: Context write tools

**Files:**
- Modify: `app/api/mcp/route.ts`

- [ ] **Step 1: Find the context cap**

Run: `rg -n "MAX_ORG_CONTEXT_CHARS" --glob '!node_modules' .`

Use the real constant. `add_org_context` must reject rather than truncate when the org would exceed it — a silently clipped document is worse than a refused one, because the founder cannot tell which half was kept. This mirrors how the ingest route treats an over-budget note.

- [ ] **Step 2: Register both tools**

Both Tier 2. The `add_org_context` summary must name the cost, because that is why it is gated:

```ts
        assertConfirmed(
          args,
          'file a document that will be re-sent, uncached, on every brief, chat answer ' +
          'and suggestion your workspace generates from now on',
        )
```

`remove_org_context` throws when `removeOrgContext` returns `ok: false`, so a document that was not there reports as an error rather than a silent success.

- [ ] **Step 3: Typecheck, full suite, commit**

```bash
npx tsc --noEmit && npm test
git add app/api/mcp/route.ts
git commit -m "feat: MCP company context tools"
```

---

### Task 8: Distribution and docs

**Files:**
- Create: `.mcp.json`
- Create: `docs/mcp.md`
- Modify: `README.md`

- [ ] **Step 1: `.mcp.json`**

`${VAR}` interpolation means no token is ever committed:

```json
{
  "mcpServers": {
    "gtm": {
      "type": "http",
      "url": "https://gtm-in-a-box-qgv7.vercel.app/api/mcp",
      "headers": { "Authorization": "Bearer ${GTM_API_TOKEN}" }
    }
  }
}
```

- [ ] **Step 2: `docs/mcp.md`**

Sections: mint a token → install → verify with `whoami` → tool reference split by tier → troubleshooting.

The troubleshooting section, which is the part that gets used:

- the token does not start with `pbk_` — it is not one of ours
- the token was minted against a different environment's database than the one being called
- the row was deleted, so the token is revoked; mint a new one
- `curl -H "Authorization: Bearer …" https://gtm-in-a-box-qgv7.vercel.app/api/mcp` to separate reachability from auth
- a 401 on every call after a deploy means the `proxy.ts` matcher exclusion did not ship

State plainly: **a token acts as the person it was minted for.** A token pasted into a shared environment is that founder's full contribute access.

Also state that publishing is gated behind `confirm: true` by design, and that an agent asking for confirmation is the system working rather than a bug.

- [ ] **Step 3: README pointer**

One line under the existing deployment section pointing at `docs/mcp.md`.

- [ ] **Step 4: Commit**

```bash
git add .mcp.json docs/mcp.md README.md
git commit -m "docs: MCP setup and tool reference"
```

---

## After the plan: what only a human can do

1. **Apply `supabase/migrations/2026-08-07-api-tokens.sql`.** Nothing works before this.
2. **Deploy**, so the `proxy.ts` exclusion is live. Until it is, every MCP request 401s no matter how correct the route is.
3. **Mint tokens and hand them out**: `npm run mint-token -- <email> "<label>"`. Shown once.
4. **Watch the first real contributions.** The confirm gate stops an agent publishing on its own, but nothing stops a founder approving eleven mediocre playbooks in a row.
