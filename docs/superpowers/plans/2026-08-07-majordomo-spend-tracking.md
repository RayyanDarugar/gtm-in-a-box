# Majordomo Spend Tracking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Route every Claude call through the Majordomo gateway, tagged with feature, surface, environment and org, with the chat route's two calls grouped into one run.

**Architecture:** One pure header-builder plus one factory in `lib/anthropic.ts`. The factory constructs a client per call with the tags baked into `defaultHeaders`; when `MAJORDOMO_API_KEY` is unset it returns exactly today's plain client, so nothing depends on the gateway being reachable. Six call sites across five files pass a required tag.

**Tech Stack:** TypeScript, `@anthropic-ai/sdk` ^0.110.0, Next.js 16 App Router, Vitest 3 (`environment: 'node'`).

**Spec:** `docs/superpowers/specs/2026-08-07-majordomo-spend-tracking-design.md`

## Global Constraints

- Base URL is exactly `https://gateway.gomajordomo.com` — **no `/v1` suffix**. The Anthropic SDK appends `/v1/messages` itself.
- `process.env.VERCEL_ENV || 'development'` — **`||`, never `??`.** Vercel sets `VERCEL_ENV` to the empty string in local dev, so `??` tags every dev call `""`.
- **Never add `import 'server-only'` to `lib/anthropic.ts`.** Vitest runs `environment: 'node'` without the `react-server` export condition, so it throws and breaks the 13 existing tests in that file. Use the runtime `typeof window !== 'undefined'` guard, exactly as `lib/supabase/service.ts` does and documents.
- Header values must never contain PII. Org ids and profile ids (uuids) are fine; emails, org names, playbook titles and free text are not.
- The feature union is the existing `CallPath` from `lib/prompts/model.ts`. Do not create a second union.
- Do not change `EFFORT`, `MAX_TOKENS`, `MODEL` or `PROMPT_VERSION`. The effort sweep is explicitly out of scope and `lib/prompts/__tests__/schemas.test.ts` pins every path to `'high'`.
- Do not modify the existing `briefRequestParams` / `chatRequestParams` / `classifyRequestParams` / `suggestionsRequestParams` / `projectSuggestRequestParams` / `ingestRequestParams` builders or their 13 tests.
- Run `npm test` and `npx tsc --noEmit` before every commit. `npm run lint` fails on a missing `eslint` binary — that is pre-existing, ignore it.
- Every commit must leave the tree compiling.

---

### Task 1: Gateway verification spike (GATE)

This task writes no repo code. It answers whether the gateway is usable at all. **If it fails, stop and report — tasks 2–5 do not proceed.**

Two questions the Majordomo docs do not answer, and every Claude call in this app depends on both: does the gateway forward the `output_config` request field (used for effort and structured output), and does streaming survive the proxy?

**Files:**
- Create: `/private/tmp/claude-501/-Users-rayyandarugar-Coding-Projects-gtm-in-a-box/36243cd9-7992-497d-80eb-809badec9098/scratchpad/majordomo-probe.ts` — a throwaway. **Do not commit it and do not put it anywhere in the repo.**

- [ ] **Step 1: Write the probe script**

Write it to the scratchpad path above, not into the repo. Environment comes from `--env-file` in Step 2, so the script loads nothing itself.

```ts
import Anthropic from '@anthropic-ai/sdk'

// A cache_control breakpoint needs >=1024 tokens of prefix on Sonnet 5 to
// cache at all, so pad well past it — this probe is also checking whether
// cache token counts survive the proxy.
const PREFIX = 'You are a test harness. Ignore this filler. '.repeat(400)

const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['answer'],
  properties: { answer: { type: 'string' } },
} as const

async function probe(label: string, useGateway: boolean) {
  const key = process.env.MAJORDOMO_API_KEY
  if (useGateway && !key) throw new Error('MAJORDOMO_API_KEY not set')
  const client = useGateway
    ? new Anthropic({
        baseURL: 'https://gateway.gomajordomo.com',
        defaultHeaders: {
          'X-Majordomo-Key': key!,
          'X-Majordomo-Provider': 'anthropic',
          'X-Majordomo-Feature': 'probe',
          'X-Majordomo-Surface': 'web',
          'X-Majordomo-Environment': 'development',
          'X-Majordomo-Org': '00000000-0000-0000-0000-000000000000',
        },
      })
    : new Anthropic()

  const stream = client.messages.stream({
    model: 'claude-sonnet-5',
    max_tokens: 1000,
    system: [
      { type: 'text', text: PREFIX, cache_control: { type: 'ephemeral' } },
    ],
    messages: [{ role: 'user', content: 'Reply with the answer "ok".' }],
    output_config: {
      effort: 'low',
      format: { type: 'json_schema', schema },
    },
  })

  let deltas = 0
  for await (const event of stream) {
    if (event.type === 'content_block_delta') deltas++
  }
  const msg = await stream.finalMessage()
  const text = msg.content.find((b) => b.type === 'text')
  console.log(`--- ${label} ---`)
  console.log('streaming deltas:', deltas)
  console.log('text:', text && text.type === 'text' ? text.text : '(none)')
  console.log('usage:', JSON.stringify(msg.usage, null, 2))
}

// Direct first, so a failure through the gateway can be attributed to the
// gateway rather than to the request shape.
await probe('DIRECT', false)
await probe('GATEWAY (run 1 — expect cache_creation)', true)
await probe('GATEWAY (run 2 — expect cache_read)', true)
```

- [ ] **Step 2: Run it**

```bash
cd "/Users/rayyandarugar/Coding Projects/gtm-in-a-box"
npx tsx --env-file=.env.local <scratchpad>/majordomo-probe.ts
```

- [ ] **Step 3: Read the result against the gate**

Record all three blocks of output. The gate passes only if, for both GATEWAY runs:

- the call returns 200 rather than a 400 about an unknown field
- `streaming deltas` is greater than zero — a proxy that buffers would return the whole message with no deltas
- `text` parses as JSON matching the schema, proving `output_config.format` was forwarded rather than dropped
- `usage` is present

Then compare `usage` between DIRECT and GATEWAY. If GATEWAY run 2 shows a non-zero `cache_read_input_tokens`, cache accounting survives the proxy.

**If any of the first four fail, STOP.** Report exactly which, with the output. Do not work around it by removing `output_config` or by disabling streaming — both are load-bearing across the whole app, and losing either is a reason not to adopt the gateway rather than a reason to change the app.

- [ ] **Step 4: Delete the probe and record the finding**

```bash
rm <scratchpad>/majordomo-probe.ts
```

Nothing is committed by this task. Report the three usage blocks verbatim.

---

### Task 2: `majordomoHeaders` and the tag types

Pure function and types only. No call site changes, no behaviour change, nothing imports it yet.

**Files:**
- Modify: `lib/anthropic.ts` (add to the top, below the existing imports)
- Modify: `lib/__tests__/anthropic.test.ts` (append a new `describe` block)
- Modify: `.env.example`

**Interfaces:**
- Consumes: `CallPath` from `lib/prompts/model.ts` — the union `'brief' | 'chat' | 'suggestions' | 'classify' | 'handoff' | 'project_suggest' | 'ingest'`.
- Produces: `type Surface = 'web' | 'mcp'`; `type CallTag = { feature: CallPath; surface: Surface; orgId: string; traceId?: string; spanName?: string }`; `majordomoHeaders(tag: CallTag): Record<string, string> | null`. Tasks 3–5 use all three.

- [ ] **Step 1: Write the failing tests**

Append to `lib/__tests__/anthropic.test.ts`. Add `afterEach` and `vi` to the existing `vitest` import, and import `majordomoHeaders` alongside the existing imports from `@/lib/anthropic`.

`vi.stubEnv` is used rather than assigning `process.env` directly so that `vi.unstubAllEnvs()` restores the real environment even when a test throws. This matters here because `.env.local` really does contain `MAJORDOMO_API_KEY` on this machine.

```ts
describe('majordomoHeaders', () => {
  const tag = {
    feature: 'brief' as const,
    surface: 'web' as const,
    orgId: '11111111-2222-3333-4444-555555555555',
  }

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('returns null when the gateway is not configured', () => {
    vi.stubEnv('MAJORDOMO_API_KEY', undefined)
    expect(majordomoHeaders(tag)).toBeNull()
  })

  it('carries the key, provider and every dimension when configured', () => {
    vi.stubEnv('MAJORDOMO_API_KEY', 'mdm_sk_test')
    vi.stubEnv('VERCEL_ENV', 'production')
    expect(majordomoHeaders(tag)).toEqual({
      'X-Majordomo-Key': 'mdm_sk_test',
      'X-Majordomo-Provider': 'anthropic',
      'X-Majordomo-Feature': 'brief',
      'X-Majordomo-Surface': 'web',
      'X-Majordomo-Environment': 'production',
      'X-Majordomo-Org': '11111111-2222-3333-4444-555555555555',
    })
  })

  it('falls back to development when VERCEL_ENV is unset', () => {
    vi.stubEnv('MAJORDOMO_API_KEY', 'mdm_sk_test')
    vi.stubEnv('VERCEL_ENV', undefined)
    expect(majordomoHeaders(tag)?.['X-Majordomo-Environment']).toBe('development')
  })

  // Vercel sets VERCEL_ENV to '' in local dev rather than leaving it undefined.
  // `??` would pass the empty string through and tag every dev call as "".
  it('falls back to development when VERCEL_ENV is the empty string', () => {
    vi.stubEnv('MAJORDOMO_API_KEY', 'mdm_sk_test')
    vi.stubEnv('VERCEL_ENV', '')
    expect(majordomoHeaders(tag)?.['X-Majordomo-Environment']).toBe('development')
  })

  it('omits the run headers entirely when no trace is given', () => {
    vi.stubEnv('MAJORDOMO_API_KEY', 'mdm_sk_test')
    const headers = majordomoHeaders(tag)!
    expect('X-Majordomo-Trace-Id' in headers).toBe(false)
    expect('X-Majordomo-Span-Name' in headers).toBe(false)
  })

  it('carries the run headers when a trace is given', () => {
    vi.stubEnv('MAJORDOMO_API_KEY', 'mdm_sk_test')
    const headers = majordomoHeaders({ ...tag, traceId: 'trace-1', spanName: 'classify' })!
    expect(headers['X-Majordomo-Trace-Id']).toBe('trace-1')
    expect(headers['X-Majordomo-Span-Name']).toBe('classify')
  })

  it('tags the feature it is given, not a fixed one', () => {
    vi.stubEnv('MAJORDOMO_API_KEY', 'mdm_sk_test')
    expect(majordomoHeaders({ ...tag, feature: 'ingest' })?.['X-Majordomo-Feature'])
      .toBe('ingest')
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run lib/__tests__/anthropic.test.ts`
Expected: FAIL — `majordomoHeaders` is not exported from `@/lib/anthropic`.

- [ ] **Step 3: Implement**

Add to `lib/anthropic.ts` immediately below the existing imports. Add `import type { CallPath } from './prompts/model'` to the existing `./prompts/model` import line, or as its own type import.

```ts
/** Where the call came from. 'mcp' is unused until the MCP server exists; the
 *  dimension is declared now because one added later cannot backfill the
 *  spend already recorded without it. */
export type Surface = 'web' | 'mcp'

export type CallTag = {
  feature: CallPath
  surface: Surface
  /** orgs.id. A uuid, deliberately — never an email, org name, playbook title
   *  or any other free text. These headers go to a third party and become
   *  dashboard facets. */
  orgId: string
  /** Set only where one user action produces more than one model call, so the
   *  calls roll up as a single run in the dashboard. */
  traceId?: string
  /** Label for this call in the run waterfall. Upstream defaults it to the
   *  model name, which is useless when every call uses the same model. */
  spanName?: string
}

/**
 * Null when the gateway is unconfigured, which is what keeps tracking strictly
 * additive — local dev, CI and the test suite never depend on it being up.
 *
 * Pure and separately exported so the branching can be tested directly: the
 * SDK keeps `defaultHeaders` on a private options object, and asserting
 * through a constructed client would depend on internals that move between
 * minor versions.
 */
export function majordomoHeaders(tag: CallTag): Record<string, string> | null {
  const key = process.env.MAJORDOMO_API_KEY
  if (!key) return null
  return {
    'X-Majordomo-Key': key,
    // The gateway infers the provider from the request path. Stating it takes
    // that inference off the critical path for the cost of one header.
    'X-Majordomo-Provider': 'anthropic',
    'X-Majordomo-Feature': tag.feature,
    'X-Majordomo-Surface': tag.surface,
    // `||`, never `??`: Vercel sets VERCEL_ENV to the empty string in local
    // dev rather than leaving it undefined, so `??` would tag every dev call
    // as "".
    'X-Majordomo-Environment': process.env.VERCEL_ENV || 'development',
    'X-Majordomo-Org': tag.orgId,
    ...(tag.traceId ? { 'X-Majordomo-Trace-Id': tag.traceId } : {}),
    ...(tag.spanName ? { 'X-Majordomo-Span-Name': tag.spanName } : {}),
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run lib/__tests__/anthropic.test.ts`
Expected: PASS, 13 existing + 7 new.

- [ ] **Step 5: Document the env var**

Append to `.env.example`:

```
# Majordomo observability gateway (https://docs.gomajordomo.com). Leaving this
# unset sends Claude calls straight to the Anthropic API untracked, which is
# the correct behaviour for local dev and CI.
MAJORDOMO_API_KEY=
```

- [ ] **Step 6: Full suite, typecheck, commit**

```bash
npx tsc --noEmit && npm test
git add lib/anthropic.ts lib/__tests__/anthropic.test.ts .env.example
git commit -m "feat: majordomo header builder"
```

---

### Task 3: The factory, and the brief route

Introduces `getAnthropicClient(tag)` and converts one call site.

**The `tag` parameter is optional in this task and becomes required in Task 5.** That is deliberate, not an oversight: making it required here would break the five call sites this task does not touch, and no commit may leave the tree failing to compile. Task 5 closes it once every call site passes one. Do not "fix" the optionality here.

**Files:**
- Modify: `lib/anthropic.ts:8-13` (replace the singleton)
- Modify: `app/api/brief/[jtbdId]/route.ts:94`
- Modify: `lib/__tests__/anthropic.test.ts`

**Interfaces:**
- Consumes: `CallTag`, `majordomoHeaders` from Task 2.
- Produces: `getAnthropicClient(tag?: CallTag): Anthropic`. Tasks 4 and 5 call it with a tag.

- [ ] **Step 1: Write the failing tests**

Append to `lib/__tests__/anthropic.test.ts`. Import `getAnthropicClient` alongside the existing imports.

`ANTHROPIC_API_KEY` must be stubbed: the SDK constructor throws when it is missing, and it is not guaranteed to be present in a test process.

```ts
describe('getAnthropicClient', () => {
  const tag = {
    feature: 'brief' as const,
    surface: 'web' as const,
    orgId: '11111111-2222-3333-4444-555555555555',
  }

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('talks to the Anthropic API directly when the gateway is unconfigured', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test')
    vi.stubEnv('MAJORDOMO_API_KEY', undefined)
    expect(getAnthropicClient(tag).baseURL).toBe('https://api.anthropic.com')
  })

  it('routes through the gateway when configured', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test')
    vi.stubEnv('MAJORDOMO_API_KEY', 'mdm_sk_test')
    expect(getAnthropicClient(tag).baseURL).toBe('https://gateway.gomajordomo.com')
  })

  // The Anthropic SDK appends /v1/messages itself. Majordomo's own examples
  // show /v1 because the OpenAI SDK wants it in the base URL; copying that
  // verbatim would produce /v1/v1/messages.
  it('does not put a /v1 suffix on the gateway base URL', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test')
    vi.stubEnv('MAJORDOMO_API_KEY', 'mdm_sk_test')
    expect(getAnthropicClient(tag).baseURL).not.toContain('/v1')
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run lib/__tests__/anthropic.test.ts`
Expected: FAIL — the current `getAnthropicClient` takes no argument and never sets `baseURL`, so the gateway cases fail.

- [ ] **Step 3: Replace the singleton**

In `lib/anthropic.ts`, delete these lines entirely:

```ts
let client: Anthropic | null = null

export function getAnthropicClient(): Anthropic {
  if (!client) client = new Anthropic()
  return client
}
```

and put in their place:

```ts
/**
 * A client per call, rather than a memoised singleton. The tag carries an org
 * id and sometimes a trace id, so a memo key would include them and the map
 * would grow without bound. An SDK client is a small object over `fetch` —
 * undici keeps its own connection pool — so this costs nothing next to a
 * model call that runs for seconds.
 *
 * No `import 'server-only'` here, for the reason documented in
 * lib/supabase/service.ts: this module is imported by tests that run under
 * vitest's node environment, where that import throws. The runtime guard below
 * is the same protection the service-role key gets.
 *
 * `tag` is optional only until every call site passes one; it becomes
 * required in the same change that converts the last of them.
 */
export function getAnthropicClient(tag?: CallTag): Anthropic {
  if (typeof window !== 'undefined') {
    throw new Error(
      'getAnthropicClient() must never run in the browser — it holds the gateway key.',
    )
  }
  const headers = tag ? majordomoHeaders(tag) : null
  if (!headers) return new Anthropic()
  return new Anthropic({
    baseURL: 'https://gateway.gomajordomo.com',
    defaultHeaders: headers,
  })
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run lib/__tests__/anthropic.test.ts`
Expected: PASS, 23 tests.

- [ ] **Step 5: Tag the brief route**

`app/api/brief/[jtbdId]/route.ts` line 94 currently reads:

```ts
    const stream = getAnthropicClient().messages.stream(briefRequestParams(request_))
```

Replace with:

```ts
    const stream = getAnthropicClient({
      feature: 'brief',
      surface: 'web',
      orgId: org.id,
    }).messages.stream(briefRequestParams(request_))
```

`org` is already in scope — it is loaded at line 33 of that file.

- [ ] **Step 6: Typecheck, full suite, commit**

```bash
npx tsc --noEmit && npm test
git add lib/anthropic.ts lib/__tests__/anthropic.test.ts "app/api/brief/[jtbdId]/route.ts"
git commit -m "feat: tagged anthropic client, wired into the brief route"
```

---

### Task 4: The chat route, and its run

The only call site making more than one model call. Both calls share a trace id so the dashboard rolls them into one run.

**Files:**
- Modify: `app/api/chat/route.ts` — around lines 89, 99, 102 and 149

**Interfaces:**
- Consumes: `getAnthropicClient(tag?: CallTag)` from Task 3.
- Produces: nothing other tasks depend on.

- [ ] **Step 1: Generate the trace id**

In `app/api/chat/route.ts`, immediately after the `org` lookup (the `if (!org) return …` guard around line 35), add:

```ts
  // One question, two model calls — classify then answer. A shared trace id is
  // what makes the dashboard bill them as a single chat turn rather than two
  // unrelated rows.
  const traceId = crypto.randomUUID()
```

`crypto` is a global in the Node runtime Next 16 uses; no import is needed.

- [ ] **Step 2: Split the one client into two**

Line 89 currently declares a single client that both calls share:

```ts
  let anthropic: ReturnType<typeof getAnthropicClient>
```

Replace with:

```ts
  // Two clients rather than one: the calls carry different features and span
  // names, and the tag is baked into each client's default headers.
  let chatClient: ReturnType<typeof getAnthropicClient>
```

Line 99 currently reads:

```ts
    anthropic = getAnthropicClient()
```

Replace with:

```ts
    chatClient = getAnthropicClient({
      feature: 'chat',
      surface: 'web',
      orgId: org.id,
      traceId,
      spanName: 'answer',
    })
```

- [ ] **Step 3: Tag the classify call**

Line 102 currently reads:

```ts
      const cMsg = await anthropic.messages.stream(classifyRequestParams(cReq)).finalMessage()
```

Replace with:

```ts
      const cMsg = await getAnthropicClient({
        feature: 'classify',
        surface: 'web',
        orgId: org.id,
        traceId,
        spanName: 'classify',
      })
        .messages.stream(classifyRequestParams(cReq))
        .finalMessage()
```

Leave the surrounding `try`/`catch` exactly as it is. Classification is deliberately best-effort — a failure there produces an honest "no hive coverage" answer instead of failing the request, and that behaviour must not change.

- [ ] **Step 4: Point the answer stream at the renamed client**

Line 149, inside the `ReadableStream`'s `start`, currently reads:

```ts
        const s = anthropic.messages.stream(chatRequestParams(chatReq))
```

Replace with:

```ts
        const s = chatClient.messages.stream(chatRequestParams(chatReq))
```

- [ ] **Step 5: Confirm no `anthropic` references remain**

Run: `rg -n "anthropic\b" app/api/chat/route.ts`
Expected: only the `import` line and `getAnthropicClient` calls. If the bare identifier `anthropic` still appears as a variable, Step 2 or 4 was missed and the file will not compile.

- [ ] **Step 6: Typecheck, full suite, commit**

```bash
npx tsc --noEmit && npm test
git add app/api/chat/route.ts
git commit -m "feat: tag both chat calls and group them into one run"
```

---

### Task 5: The remaining three call sites, and close the tag

Converts suggestions, ingest and project suggestion, then makes `tag` required so a future call site cannot go untagged.

**Files:**
- Modify: `app/api/suggestions/route.ts:63-64`
- Modify: `app/api/ingest/extract/route.ts` — the auth block near line 28, and line 65
- Modify: `app/(app)/projects/actions.ts:54-55`
- Modify: `lib/anthropic.ts` — the factory signature

**Interfaces:**
- Consumes: `getAnthropicClient(tag?: CallTag)` from Task 3.
- Produces: `getAnthropicClient(tag: CallTag): Anthropic` — `tag` no longer optional.

- [ ] **Step 1: Tag the suggestions route**

`app/api/suggestions/route.ts` lines 63-64 currently read:

```ts
    const msg = await getAnthropicClient()
      .messages.stream(suggestionsRequestParams(req))
```

Replace with:

```ts
    const msg = await getAnthropicClient({
      feature: 'suggestions',
      surface: 'web',
      orgId: org.id,
    })
      .messages.stream(suggestionsRequestParams(req))
```

`org` is already in scope — loaded at line 26.

- [ ] **Step 2: Give the ingest route an org id**

`app/api/ingest/extract/route.ts` authenticates the user but never loads the profile, so it has no org id. After the existing `if (!user) return …` guard (around line 28), add:

```ts
  // This route is the one Claude call site that had no reason to load the
  // profile. It needs one now only to attribute the spend. One round trip on a
  // route that already allows itself 300 seconds.
  const { data: profile } = await supabase
    .from('profiles').select('org_id').eq('id', user.id).single()
  if (!profile) return NextResponse.json({ error: 'No profile' }, { status: 401 })
```

This matches how `app/api/chat/route.ts` and `app/api/suggestions/route.ts` already handle a missing profile, so the failure shape is consistent across routes.

- [ ] **Step 3: Tag the ingest call**

Line 65 currently reads:

```ts
    const stream = getAnthropicClient().messages.stream(ingestRequestParams(request_))
```

Replace with:

```ts
    const stream = getAnthropicClient({
      feature: 'ingest',
      surface: 'web',
      orgId: profile.org_id,
    }).messages.stream(ingestRequestParams(request_))
```

Note this uses `profile.org_id` directly — unlike the other routes, this one has no need for the full `orgs` row and must not add a second query to fetch one.

- [ ] **Step 4: Tag the project suggestion call**

`app/(app)/projects/actions.ts` lines 54-55 currently read:

```ts
    const res = await getAnthropicClient()
      .messages.stream(projectSuggestRequestParams({ system, messages }))
```

Replace with:

```ts
    const res = await getAnthropicClient({
      feature: 'project_suggest',
      surface: 'web',
      orgId: args.org.id,
    })
      .messages.stream(projectSuggestRequestParams({ system, messages }))
```

`args.org` is a parameter of the enclosing function, already in scope.

- [ ] **Step 5: Verify every call site is tagged**

Run: `rg -n "getAnthropicClient\(\)" app lib`
Expected: **no matches.** Any match is an untagged call site and must be tagged before continuing.

- [ ] **Step 6: Make the tag required**

In `lib/anthropic.ts`, change the signature and drop the now-dead optionality, including the sentence in the doc comment that describes it as temporary:

```ts
export function getAnthropicClient(tag: CallTag): Anthropic {
```

and inside the body:

```ts
  const headers = majordomoHeaders(tag)
```

Delete this paragraph from the doc comment, since it is no longer true:

```
 * `tag` is optional only until every call site passes one; it becomes
 * required in the same change that converts the last of them.
```

and replace it with:

```
 * `tag` is required so that a new call site cannot be added untagged — an
 * untagged call is invisible spend, and a convention would not have stopped
 * it.
```

- [ ] **Step 7: Typecheck, full suite, commit**

`tsc` is the real test of Step 6: if any call site still omits the tag, this fails.

```bash
npx tsc --noEmit && npm test
git add lib/anthropic.ts app/api/suggestions/route.ts app/api/ingest/extract/route.ts "app/(app)/projects/actions.ts"
git commit -m "feat: tag the remaining call sites and require the tag"
```

---

## After the plan: what only a human can do

These are not implementation steps. Report them rather than attempting them.

1. **Toggle the four metadata keys Active** in the Majordomo dashboard, under Usage → Metadata Keys: `Feature`, `Surface`, `Environment`, `Org`. Keys are auto-discovered on first use but are not filterable until switched on by hand. Nothing looks wrong before this; the data is recorded the whole time.
2. **Confirm a chat turn appears as one run with two calls**, not two runs.
3. **Run a real transcript through ingestion and read `cache_read_input_tokens`.** This answers a question open since Phase 5: whether the ingest cache breakpoint has ever actually cached. Its prefix is roughly 3,600 characters, which straddles Sonnet 5's 1,024-token minimum, below which the API reports zero silently rather than erroring. If it is zero, either the cached prefix carries more or `cache_control` comes off.
4. **Know the escape hatch before the presentation.** The gateway is now in the request path of every Claude call. Unsetting `MAJORDOMO_API_KEY` restores direct calls with no code change — on Vercel, an env change and a redeploy.
