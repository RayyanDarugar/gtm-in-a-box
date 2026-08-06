# Phase 4 — Voice and Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the brief and chat lead with concrete advice instead of a coverage disclaimer, let the model give uncited general-practice guidance that is visibly marked as such, render markdown, and make cached output actually refresh when the prompt changes.

**Architecture:** The "it over-indexes on what we input" complaint is enforced by `briefSchema`, which requires a `playbook_id` on every learning and every avoid item. So this is a schema change (allow uncited points), a prompt change (answer first, disclaim after), and a render change (action above evidence, provenance marked per point) landing together. Markdown composes with citations inside the renderer via a remark plugin rather than by splitting text first. A `PROMPT_VERSION` stored on both cache tables makes prompt edits visible without hand-written SQL.

**Tech Stack:** Next.js 16 (App Router) · React 19 · Tailwind 4 · Supabase · `@anthropic-ai/sdk` · Zod 4 · Vitest · new: `react-markdown`, `remark-gfm`, `unist-util-visit`

**Spec:** `docs/superpowers/specs/2026-08-05-gtm-in-a-box-voice-and-polish-design.md`

## Global Constraints

- Model is `claude-sonnet-5`. Never pass `thinking`. Never pass `temperature` / `top_p` / `top_k` — Sonnet 5 rejects them with a 400. Always stream.
- Structured-output JSON Schemas require `additionalProperties: false` on **every** object and must contain **no** `minItems` and **no** `minLength`. Length constraints live in Zod only.
- The corpus block carries the single `cache_control` breakpoint and nothing dynamic may precede it. Block order stays `system → corpus → org context → task`.
- Tests are Vitest, `environment: 'node'`, and `vitest.config.ts` includes **only** `**/__tests__/**/*.test.ts`. Do not add `.test.tsx` files — they will not run. Logic that needs testing goes in `lib/`; React components stay thin and are verified manually.
- Raw HTML rendering stays **disabled** in the markdown renderer. Do not add `rehype-raw`.
- Uncited points are represented by `playbook_id: ""` — an empty string. Never `null`, never an absent key.
- No forms are touched in this phase, so `lib/form-values.ts` does not apply.
- Run the full suite (`npm test`) before every commit. It is at 260 passing tests at the start of this plan.

---

## File Structure

**Create:**
- `lib/prompts/cache.ts` — pure cache-decision functions for briefs and suggestions
- `lib/prompts/__tests__/cache.test.ts`
- `lib/prompts/sanitize.ts` — strips hallucinated citations out of a parsed brief
- `lib/prompts/__tests__/sanitize.test.ts`
- `lib/markdown/cite.ts` — remark plugin + url transform for `[[pb:id]]` markers
- `lib/markdown/__tests__/cite.test.ts`
- `components/Markdown.tsx` — thin react-markdown wrapper
- `supabase/migrations/2026-08-05-prompt-version.sql`

**Modify:**
- `lib/prompts/model.ts` — add `PROMPT_VERSION`
- `lib/prompts/schemas.ts` — new brief shape
- `lib/prompts/brief.ts` — `BRIEF_SYSTEM` rewrite
- `lib/prompts/chat.ts` — `CHAT_SYSTEM` rewrite
- `app/api/brief/[jtbdId]/route.ts` — cache decision, sanitize, store version
- `app/api/suggestions/route.ts` — cache decision, store version
- `components/BriefPanel.tsx` — new order + provenance markers
- `components/ChatPane.tsx` — render via `Markdown`
- `components/SuggestionCards.tsx` — Regenerate link
- `app/globals.css` — `.md-body` prose styles
- `lib/prompts/__tests__/schemas.test.ts` — update to the new shape

**Delete:**
- `components/CitedText.tsx` — replaced by `Markdown` (see Task 5)

---

## Task 1: Prompt version and cache decisions

**Files:**
- Create: `lib/prompts/cache.ts`, `lib/prompts/__tests__/cache.test.ts`, `supabase/migrations/2026-08-05-prompt-version.sql`
- Modify: `lib/prompts/model.ts`, `app/api/brief/[jtbdId]/route.ts`, `app/api/suggestions/route.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `PROMPT_VERSION: string` from `lib/prompts/model.ts`; `briefCacheDecision(args) => 'regenerate' | 'serve-fresh' | 'serve-stale'` and `suggestionsCacheUsable(args) => boolean` from `lib/prompts/cache.ts`.

- [ ] **Step 1: Write the failing test**

Create `lib/prompts/__tests__/cache.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { briefCacheDecision, suggestionsCacheUsable } from '@/lib/prompts/cache'

const V = 'v-current'
const fresh = { corpus_hash: 'c1', profile_hash: 'p1', prompt_version: V }

describe('briefCacheDecision', () => {
  it('regenerates when there is no cached row', () => {
    expect(
      briefCacheDecision({ cached: null, corpusHash: 'c1', profileHash: 'p1', promptVersion: V }),
    ).toBe('regenerate')
  })

  it('serves a row whose hashes and version all match', () => {
    expect(
      briefCacheDecision({ cached: fresh, corpusHash: 'c1', profileHash: 'p1', promptVersion: V }),
    ).toBe('serve-fresh')
  })

  it('serves stale when new playbooks landed but the prompt is unchanged', () => {
    expect(
      briefCacheDecision({ cached: fresh, corpusHash: 'c2', profileHash: 'p1', promptVersion: V }),
    ).toBe('serve-stale')
  })

  it('serves stale when the org profile changed but the prompt is unchanged', () => {
    expect(
      briefCacheDecision({ cached: fresh, corpusHash: 'c1', profileHash: 'p2', promptVersion: V }),
    ).toBe('serve-stale')
  })

  // The whole point of the version column: a voice change must not be shown
  // as "stale but here it is anyway" — the old voice is what we are hiding.
  it('regenerates on a version mismatch even when both hashes still match', () => {
    expect(
      briefCacheDecision({
        cached: { ...fresh, prompt_version: 'v-old' },
        corpusHash: 'c1',
        profileHash: 'p1',
        promptVersion: V,
      }),
    ).toBe('regenerate')
  })

  it('regenerates on a version mismatch in preference to reporting staleness', () => {
    expect(
      briefCacheDecision({
        cached: { corpus_hash: 'c9', profile_hash: 'p9', prompt_version: 'v-old' },
        corpusHash: 'c1',
        profileHash: 'p1',
        promptVersion: V,
      }),
    ).toBe('regenerate')
  })

  // Rows written before the migration backfill to ''.
  it('regenerates a pre-migration row with an empty version', () => {
    expect(
      briefCacheDecision({
        cached: { ...fresh, prompt_version: '' },
        corpusHash: 'c1',
        profileHash: 'p1',
        promptVersion: V,
      }),
    ).toBe('regenerate')
  })
})

describe('suggestionsCacheUsable', () => {
  it('is false with no cached row', () => {
    expect(
      suggestionsCacheUsable({ cached: null, profileHash: 'p1', promptVersion: V }),
    ).toBe(false)
  })

  it('is true when profile hash and version both match', () => {
    expect(
      suggestionsCacheUsable({
        cached: { profile_hash: 'p1', prompt_version: V },
        profileHash: 'p1',
        promptVersion: V,
      }),
    ).toBe(true)
  })

  it('is false when the profile changed', () => {
    expect(
      suggestionsCacheUsable({
        cached: { profile_hash: 'p2', prompt_version: V },
        profileHash: 'p1',
        promptVersion: V,
      }),
    ).toBe(false)
  })

  it('is false when the prompt version changed', () => {
    expect(
      suggestionsCacheUsable({
        cached: { profile_hash: 'p1', prompt_version: 'v-old' },
        profileHash: 'p1',
        promptVersion: V,
      }),
    ).toBe(false)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/prompts/__tests__/cache.test.ts`
Expected: FAIL — cannot resolve `@/lib/prompts/cache`.

- [ ] **Step 3: Add `PROMPT_VERSION`**

In `lib/prompts/model.ts`, add below the `MODEL` export:

```ts
/**
 * Bump whenever any system prompt's wording or any structured-output schema
 * changes. Cached briefs and suggestions carrying a different value are
 * regenerated rather than served — a voice change must not surface as stale
 * content the reader is merely nudged to refresh.
 */
export const PROMPT_VERSION = '2026-08-05a'
```

- [ ] **Step 4: Write the cache decision functions**

Create `lib/prompts/cache.ts`:

```ts
/**
 * Cache-freshness rules for generated briefs and suggestions.
 *
 * Two different kinds of miss, deliberately distinguished:
 *  - hash drift (new playbooks, edited org profile) → the cached answer is
 *    still real content, so it is served and flagged stale.
 *  - prompt-version drift → the cached answer is written in a voice we have
 *    replaced, so it is never shown.
 */

export type BriefCacheDecision = 'regenerate' | 'serve-fresh' | 'serve-stale'

type CachedBrief = {
  corpus_hash: string
  profile_hash: string
  prompt_version: string
}

export function briefCacheDecision(args: {
  cached: CachedBrief | null | undefined
  corpusHash: string
  profileHash: string
  promptVersion: string
}): BriefCacheDecision {
  const { cached, corpusHash, profileHash, promptVersion } = args
  if (!cached) return 'regenerate'
  // Checked before the hashes: a version mismatch outranks staleness.
  if (cached.prompt_version !== promptVersion) return 'regenerate'
  if (cached.corpus_hash !== corpusHash) return 'serve-stale'
  if (cached.profile_hash !== profileHash) return 'serve-stale'
  return 'serve-fresh'
}

export function suggestionsCacheUsable(args: {
  cached: { profile_hash: string; prompt_version: string } | null | undefined
  profileHash: string
  promptVersion: string
}): boolean {
  const { cached, profileHash, promptVersion } = args
  if (!cached) return false
  return cached.profile_hash === profileHash && cached.prompt_version === promptVersion
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run lib/prompts/__tests__/cache.test.ts`
Expected: PASS, 11 tests.

- [ ] **Step 6: Write the migration**

Create `supabase/migrations/2026-08-05-prompt-version.sql`:

```sql
begin;

alter table briefs      add column if not exists prompt_version text not null default '';
alter table suggestions add column if not exists prompt_version text not null default '';

-- Both tables are caches, not records. Every stored brief predates the
-- situation/first_moves shape and every stored suggestion predates the new
-- voice, so clearing them is the migration, not data loss. Emptying briefs
-- here is also what lets BriefPanel drop its old-shape compatibility branch:
-- no surviving row can carry what_it_is / first_steps.
delete from briefs;
delete from suggestions;

commit;
```

- [ ] **Step 7: Wire the brief route**

In `app/api/brief/[jtbdId]/route.ts`:

Add to the imports:

```ts
import { MODEL, PROMPT_VERSION } from '@/lib/prompts/model'
import { briefCacheDecision } from '@/lib/prompts/cache'
```

(the existing `import { MODEL } from '@/lib/prompts/model'` line is replaced by the one above)

Replace the cached-read block — currently:

```ts
    if (!force) {
      const { data: cached } = await supabase
        .from('briefs')
        .select('content, corpus_hash, profile_hash')
        .eq('org_id', org.id)
        .eq('jtbd_id', jtbdId)
        .maybeSingle()
      if (cached) {
        return NextResponse.json({
          brief: cached.content,
          cached: true,
          stale: cached.corpus_hash !== cHash || cached.profile_hash !== pHash,
        })
      }
    }
```

with:

```ts
    if (!force) {
      const { data: cached } = await supabase
        .from('briefs')
        .select('content, corpus_hash, profile_hash, prompt_version')
        .eq('org_id', org.id)
        .eq('jtbd_id', jtbdId)
        .maybeSingle()
      const decision = briefCacheDecision({
        cached,
        corpusHash: cHash,
        profileHash: pHash,
        promptVersion: PROMPT_VERSION,
      })
      if (decision !== 'regenerate') {
        return NextResponse.json({
          brief: cached!.content,
          cached: true,
          stale: decision === 'serve-stale',
        })
      }
    }
```

And in the final `upsert`, add `prompt_version` alongside `model`:

```ts
      model: MODEL,
      prompt_version: PROMPT_VERSION,
```

- [ ] **Step 8: Wire the suggestions route**

In `app/api/suggestions/route.ts`, add the imports:

```ts
import { PROMPT_VERSION } from '@/lib/prompts/model'
import { suggestionsCacheUsable } from '@/lib/prompts/cache'
```

Replace the cached-read block — currently:

```ts
    if (!force) {
      const { data: cached } = await supabase
        .from('suggestions')
        .select('content, profile_hash')
        .eq('org_id', org.id)
        .maybeSingle()
      if (cached && cached.profile_hash === pHash) {
        return NextResponse.json({ suggestions: cached.content, cached: true })
      }
    }
```

with:

```ts
    if (!force) {
      const { data: cached } = await supabase
        .from('suggestions')
        .select('content, profile_hash, prompt_version')
        .eq('org_id', org.id)
        .maybeSingle()
      if (suggestionsCacheUsable({ cached, profileHash: pHash, promptVersion: PROMPT_VERSION })) {
        return NextResponse.json({ suggestions: cached!.content, cached: true })
      }
    }
```

And in the final `upsert` object, add:

```ts
      prompt_version: PROMPT_VERSION,
```

- [ ] **Step 9: Run the full suite**

Run: `npm test`
Expected: PASS. 260 existing + 11 new = 271.

- [ ] **Step 10: Typecheck**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 11: Commit**

```bash
git add lib/prompts/cache.ts lib/prompts/__tests__/cache.test.ts lib/prompts/model.ts \
  supabase/migrations/2026-08-05-prompt-version.sql \
  "app/api/brief/[jtbdId]/route.ts" app/api/suggestions/route.ts
git commit -m "feat: version the brief and suggestion caches on the prompt

A prompt rewrite left every cached brief serving the old voice, and the route
did not even mark it stale, because neither the corpus nor the profile hash
moved. Version mismatch is now a cache miss rather than staleness: stale is
right for new playbooks, wrong for a voice we are replacing."
```

**Note for the operator:** this migration must be applied by Rayyan in the Supabase SQL editor before the new voice is visible. Flag it at the end of the task.

---

## Task 2: Brief schema and panel — narrative lead, optional citations

**Files:**
- Modify: `lib/prompts/schemas.ts`, `lib/prompts/__tests__/schemas.test.ts`, `components/BriefPanel.tsx:68-125`

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: `briefSchema` with fields `situation: string`, `first_moves: { move, playbook_id }[]`, `hive_learnings: { point, playbook_id }[]`, `avoid: { point, playbook_id }[]`, `who_to_talk_to: { contributor, why }[]`; and the matching `briefJsonSchema`. `type Brief = z.infer<typeof briefSchema>`.

- [ ] **Step 1: Rewrite the schema tests**

Replace the `describe('briefSchema')` and `describe('briefJsonSchema')` blocks in `lib/prompts/__tests__/schemas.test.ts` with:

```ts
describe('briefSchema', () => {
  const valid = {
    situation: 'You are pre-launch with no pipeline and a stack-defined segment.',
    first_moves: [
      { move: 'Pick two lookalike accounts', playbook_id: 'pb-1' },
      { move: 'Write the ICP as an exclusion list', playbook_id: '' },
    ],
    hive_learnings: [{ point: 'TheirStack beat keyword search', playbook_id: 'pb-1' }],
    avoid: [{ point: 'Hawser drops hard keywords', playbook_id: 'pb-2' }],
    who_to_talk_to: [{ contributor: 'Thomas Zang', why: 'Ran this at Checksum' }],
  }

  it('accepts a well-formed brief', () => {
    expect(briefSchema.parse(valid)).toEqual(valid)
  })

  it('accepts an uncited avoid point — general practice needs no playbook', () => {
    const general = { ...valid, avoid: [{ point: 'No paid before organic pull', playbook_id: '' }] }
    expect(() => briefSchema.parse(general)).not.toThrow()
  })

  it('accepts an uncited first move', () => {
    const general = { ...valid, first_moves: [{ move: 'Instrument activation', playbook_id: '' }] }
    expect(() => briefSchema.parse(general)).not.toThrow()
  })

  // Permissive on purpose. Enforcing a citation here would turn one bad
  // bullet into a 502 for the whole brief; sanitizeBriefCitations drops it
  // instead. See spec section 3.2.
  it('does not reject an uncited hive learning at parse time', () => {
    const bad = { ...valid, hive_learnings: [{ point: 'unsourced', playbook_id: '' }] }
    expect(() => briefSchema.parse(bad)).not.toThrow()
  })

  it('still requires the playbook_id key to be present', () => {
    const bad = { ...valid, hive_learnings: [{ point: 'no key at all' }] }
    expect(() => briefSchema.parse(bad)).toThrow()
  })

  it('requires at least one first move', () => {
    expect(() => briefSchema.parse({ ...valid, first_moves: [] })).toThrow()
  })

  it('requires a non-empty situation', () => {
    expect(() => briefSchema.parse({ ...valid, situation: '' })).toThrow()
  })

  it('allows empty learnings and avoid for a zero-coverage job', () => {
    expect(() => briefSchema.parse({ ...valid, hive_learnings: [], avoid: [] })).not.toThrow()
  })
})

describe('briefJsonSchema', () => {
  it('sets additionalProperties false, as structured outputs require', () => {
    expect(briefJsonSchema.additionalProperties).toBe(false)
  })

  it('declares every top-level field as required', () => {
    expect(briefJsonSchema.required).toEqual([
      'situation',
      'first_moves',
      'hive_learnings',
      'avoid',
      'who_to_talk_to',
    ])
  })

  it('carries no minItems or minLength anywhere — structured outputs reject them', () => {
    const json = JSON.stringify(briefJsonSchema)
    expect(json).not.toContain('minItems')
    expect(json).not.toContain('minLength')
  })

  it('sets additionalProperties false on every nested object', () => {
    const seen: boolean[] = []
    const walk = (node: unknown): void => {
      if (typeof node !== 'object' || node === null) return
      const obj = node as Record<string, unknown>
      if (obj.type === 'object') seen.push(obj.additionalProperties === false)
      for (const value of Object.values(obj)) walk(value)
    }
    walk(briefJsonSchema)
    expect(seen.length).toBeGreaterThan(1)
    expect(seen.every(Boolean)).toBe(true)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/prompts/__tests__/schemas.test.ts`
Expected: FAIL — the current schema has no `situation` / `first_moves`.

- [ ] **Step 3: Rewrite the schema**

In `lib/prompts/schemas.ts`, replace the `citedPoint` const and `briefSchema` / `briefJsonSchema` with:

```ts
/**
 * A point that may or may not be backed by a hive playbook.
 * `playbook_id: ''` means general practice, not a failed citation — the
 * distinction is what lets the brief lead with advice without dressing
 * general reasoning up as something a named person ran.
 *
 * Deliberately permissive: no `.min(1)` on playbook_id, even for
 * hive_learnings where a citation is conceptually mandatory. Enforcing it
 * here would fail the whole brief over one bullet; sanitizeBriefCitations
 * drops the offending point instead.
 */
const point = z.object({
  point: z.string().min(1),
  playbook_id: z.string(),
})

const move = z.object({
  move: z.string().min(1),
  playbook_id: z.string(),
})

export const briefSchema = z.object({
  situation: z.string().min(1),
  first_moves: z.array(move).min(1),
  hive_learnings: z.array(point),
  avoid: z.array(point),
  who_to_talk_to: z.array(
    z.object({ contributor: z.string().min(1), why: z.string().min(1) }),
  ),
})

export type Brief = z.infer<typeof briefSchema>

/**
 * Hand-written JSON Schema for `output_config.format`.
 * Structured outputs require `additionalProperties: false` on every object
 * and do not support string/array length constraints — so `minItems` and
 * `minLength` live only in the Zod schema, which validates the response.
 */
export const briefJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['situation', 'first_moves', 'hive_learnings', 'avoid', 'who_to_talk_to'],
  properties: {
    situation: { type: 'string' },
    first_moves: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['move', 'playbook_id'],
        properties: { move: { type: 'string' }, playbook_id: { type: 'string' } },
      },
    },
    hive_learnings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['point', 'playbook_id'],
        properties: { point: { type: 'string' }, playbook_id: { type: 'string' } },
      },
    },
    avoid: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['point', 'playbook_id'],
        properties: { point: { type: 'string' }, playbook_id: { type: 'string' } },
      },
    },
    who_to_talk_to: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['contributor', 'why'],
        properties: { contributor: { type: 'string' }, why: { type: 'string' } },
      },
    },
  },
} as const
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/prompts/__tests__/schemas.test.ts`
Expected: PASS.

- [ ] **Step 5: Rewrite the BriefPanel body**

`BriefPanel` reads `brief.what_it_is`, `brief.why_now`, and `brief.first_steps`, so it stops compiling the moment Step 3 lands. It is rewritten here, in the same task and the same commit, so that every commit on this branch typechecks.

In `components/BriefPanel.tsx`, replace the whole `{brief && ( ... )}` block (currently lines 68–125) with:

```tsx
      {brief && (
        <div className="mt-4 flex flex-col gap-5">
          <p>{brief.situation}</p>

          <div>
            <h3 className="font-semibold">First moves</h3>
            <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5">
              {brief.first_moves.map((m, i) => (
                <li key={i}>
                  {m.move} <Provenance playbookId={m.playbook_id} />
                </li>
              ))}
            </ol>
          </div>

          {brief.hive_learnings.length > 0 && (
            <div>
              <h3 className="font-semibold">What the hive learned</h3>
              <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
                {brief.hive_learnings.map((l, i) => (
                  <li key={i}>
                    {l.point} <Provenance playbookId={l.playbook_id} />
                  </li>
                ))}
              </ul>
            </div>
          )}

          {brief.avoid.length > 0 && (
            <div>
              <h3 className="font-semibold">What to avoid</h3>
              <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
                {brief.avoid.map((a, i) => (
                  <li key={i}>
                    {a.point} <Provenance playbookId={a.playbook_id} />
                  </li>
                ))}
              </ul>
            </div>
          )}

          {brief.who_to_talk_to.length > 0 && (
            <div>
              <h3 className="font-semibold">Who to talk to</h3>
              <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
                {brief.who_to_talk_to.map((w, i) => (
                  <li key={i}><strong>{w.contributor}</strong> — {w.why}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
```

Add this component at the bottom of the same file, after the `BriefPanel` function:

```tsx
/**
 * Per-point provenance. A cited point links to the playbook backing it; an
 * uncited one is general practice and says so. Both are marked in the same
 * place at the same weight, so the reader can tell proven from reasoned
 * without the brief being split into two sections.
 */
function Provenance({ playbookId }: { playbookId: string }) {
  if (playbookId === '') {
    return (
      <span className="font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
        ·general practice
      </span>
    )
  }
  return (
    <a
      href={`#playbook-${playbookId}`}
      className="font-[family-name:var(--font-space-mono)] text-xs underline"
    >
      source
    </a>
  )
}
```

The section heading is "First moves", not "Start here" — `SuggestionCards` already uses "Start here" on the dashboard and two different meanings under one label is worse than a rename.

- [ ] **Step 6: Run the full suite and typecheck**

Run: `npm test && npx tsc --noEmit`
Expected: PASS, and **no** type errors. If `tsc` still reports errors in `BriefPanel.tsx`, Step 5 is incomplete — do not commit.

- [ ] **Step 7: Commit**

```bash
git add lib/prompts/schemas.ts lib/prompts/__tests__/schemas.test.ts components/BriefPanel.tsx
git commit -m "feat: brief leads with a narrative and marks its provenance

hive_learnings and avoid both required a playbook_id, so the model could only
restate our own entered tactics back as warnings — the 'it over-indexes on
what we input' complaint was the schema, not the prompt. what_it_is and
why_now collapse into a company-specific situation paragraph; first_steps
becomes first_moves and can cite.

BriefPanel moves action above evidence and marks each point as either sourced
or general practice, so a founder can still tell proven from reasoned."
```

---

## Task 3: Citation sanitizing

**Files:**
- Create: `lib/prompts/sanitize.ts`, `lib/prompts/__tests__/sanitize.test.ts`
- Modify: `app/api/brief/[jtbdId]/route.ts`

**Interfaces:**
- Consumes: `Brief` from `lib/prompts/schemas.ts` (Task 2).
- Produces: `sanitizeBriefCitations(brief: Brief, allowedIds: string[]): Brief`.

- [ ] **Step 1: Write the failing test**

Create `lib/prompts/__tests__/sanitize.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { sanitizeBriefCitations } from '@/lib/prompts/sanitize'
import type { Brief } from '@/lib/prompts/schemas'

const ALLOWED = ['pb-real-1', 'pb-real-2']

function brief(over: Partial<Brief> = {}): Brief {
  return {
    situation: 'Pre-launch, no pipeline.',
    first_moves: [{ move: 'Pull two lookalike accounts', playbook_id: 'pb-real-1' }],
    hive_learnings: [{ point: 'Stack-first search won', playbook_id: 'pb-real-1' }],
    avoid: [{ point: 'Pure keyword search', playbook_id: 'pb-real-2' }],
    who_to_talk_to: [{ contributor: 'Thomas Zang', why: 'Ran it at Checksum' }],
    ...over,
  }
}

describe('sanitizeBriefCitations', () => {
  it('leaves a fully valid brief untouched', () => {
    const input = brief()
    expect(sanitizeBriefCitations(input, ALLOWED)).toEqual(input)
  })

  it('drops a hive learning citing an id that was never injected', () => {
    const out = sanitizeBriefCitations(
      brief({ hive_learnings: [{ point: 'invented', playbook_id: 'pb-ghost' }] }),
      ALLOWED,
    )
    expect(out.hive_learnings).toEqual([])
  })

  it('drops an uncited hive learning — a claim about someone with no source', () => {
    const out = sanitizeBriefCitations(
      brief({ hive_learnings: [{ point: 'unsourced', playbook_id: '' }] }),
      ALLOWED,
    )
    expect(out.hive_learnings).toEqual([])
  })

  it('keeps valid hive learnings while dropping invalid ones from the same list', () => {
    const out = sanitizeBriefCitations(
      brief({
        hive_learnings: [
          { point: 'real', playbook_id: 'pb-real-2' },
          { point: 'invented', playbook_id: 'pb-ghost' },
        ],
      }),
      ALLOWED,
    )
    expect(out.hive_learnings).toEqual([{ point: 'real', playbook_id: 'pb-real-2' }])
  })

  // The advice may still be sound; only the attribution was invented.
  it('downgrades a bad citation on an avoid point instead of dropping it', () => {
    const out = sanitizeBriefCitations(
      brief({ avoid: [{ point: 'No paid yet', playbook_id: 'pb-ghost' }] }),
      ALLOWED,
    )
    expect(out.avoid).toEqual([{ point: 'No paid yet', playbook_id: '' }])
  })

  it('downgrades a bad citation on a first move instead of dropping it', () => {
    const out = sanitizeBriefCitations(
      brief({ first_moves: [{ move: 'Ship a landing page', playbook_id: 'pb-ghost' }] }),
      ALLOWED,
    )
    expect(out.first_moves).toEqual([{ move: 'Ship a landing page', playbook_id: '' }])
  })

  it('leaves a legitimately uncited avoid point alone', () => {
    const input = brief({ avoid: [{ point: 'No paid yet', playbook_id: '' }] })
    expect(sanitizeBriefCitations(input, ALLOWED).avoid).toEqual([
      { point: 'No paid yet', playbook_id: '' },
    ])
  })

  it('empties hive_learnings when nothing was injected at all', () => {
    const out = sanitizeBriefCitations(brief(), [])
    expect(out.hive_learnings).toEqual([])
    expect(out.first_moves).toEqual([{ move: 'Pull two lookalike accounts', playbook_id: '' }])
  })

  it('does not mutate its input', () => {
    const input = brief({ hive_learnings: [{ point: 'invented', playbook_id: 'pb-ghost' }] })
    sanitizeBriefCitations(input, ALLOWED)
    expect(input.hive_learnings).toEqual([{ point: 'invented', playbook_id: 'pb-ghost' }])
  })

  it('leaves situation and who_to_talk_to alone', () => {
    const out = sanitizeBriefCitations(brief(), [])
    expect(out.situation).toBe('Pre-launch, no pipeline.')
    expect(out.who_to_talk_to).toEqual([{ contributor: 'Thomas Zang', why: 'Ran it at Checksum' }])
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/prompts/__tests__/sanitize.test.ts`
Expected: FAIL — cannot resolve `@/lib/prompts/sanitize`.

- [ ] **Step 3: Write the sanitizer**

Create `lib/prompts/sanitize.ts`:

```ts
import type { Brief } from './schemas'

/**
 * Strips citations the model invented.
 *
 * Brief citations were previously not checked at all — chat runs every
 * [[pb:id]] marker through parseCitations, but the brief path only Zod-checked
 * that playbook_id was a string, so a hallucinated id rendered as a live
 * source link.
 *
 * Two different remedies, because the sections make different claims:
 *  - hive_learnings asserts that a named person did something. A point that
 *    cannot be traced to an injected playbook is a fabrication about someone's
 *    experience, so it is dropped outright — including an uncited one.
 *  - avoid and first_moves are advice that stands on its own. Only the
 *    attribution was invented, so the point survives as general practice.
 */
export function sanitizeBriefCitations(brief: Brief, allowedIds: string[]): Brief {
  const allowed = new Set(allowedIds)
  const cited = (id: string) => id !== '' && allowed.has(id)

  return {
    ...brief,
    first_moves: brief.first_moves.map((m) =>
      cited(m.playbook_id) ? m : { ...m, playbook_id: '' },
    ),
    hive_learnings: brief.hive_learnings.filter((p) => cited(p.playbook_id)),
    avoid: brief.avoid.map((p) => (cited(p.playbook_id) ? p : { ...p, playbook_id: '' })),
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/prompts/__tests__/sanitize.test.ts`
Expected: PASS, 10 tests.

- [ ] **Step 5: Wire it into the brief route**

In `app/api/brief/[jtbdId]/route.ts`, add to the imports:

```ts
import { sanitizeBriefCitations } from '@/lib/prompts/sanitize'
```

The allowlist must be exactly the ids `serializeCorpus` injects, which is the **published** playbooks only. Replace the block that currently reads:

```ts
  const parsed = briefSchema.safeParse(parsedJson)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Brief failed validation.', issues: parsed.error.issues },
      { status: 502 },
    )
  }

  await supabase.from('briefs').upsert(
    {
      org_id: org.id,
      jtbd_id: jtbdId,
      content: parsed.data,
```

with:

```ts
  const parsed = briefSchema.safeParse(parsedJson)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Brief failed validation.', issues: parsed.error.issues },
      { status: 502 },
    )
  }

  // Exactly what serializeCorpus injected — it filters to published, so
  // anything else was never in the model's context and cannot be a real
  // citation.
  const injectedIds = playbooks.filter((p) => p.status === 'published').map((p) => p.id)
  const brief = sanitizeBriefCitations(parsed.data, injectedIds)

  await supabase.from('briefs').upsert(
    {
      org_id: org.id,
      jtbd_id: jtbdId,
      content: brief,
```

Then change the final return from `parsed.data` to `brief`:

```ts
  return NextResponse.json({ brief, cached: false, stale: false })
```

- [ ] **Step 6: Run the full suite**

Run: `npm test`
Expected: PASS. (`npx tsc --noEmit` still reports BriefPanel errors from Task 2 — expected until Task 4.)

- [ ] **Step 7: Commit**

```bash
git add lib/prompts/sanitize.ts lib/prompts/__tests__/sanitize.test.ts "app/api/brief/[jtbdId]/route.ts"
git commit -m "feat: validate brief citations against the injected playbooks

Chat drops [[pb:id]] markers whose id was never injected; the brief path had
no equivalent check, so a hallucinated id rendered as a live source link.
Unciteable hive_learnings are dropped outright — that section asserts a named
person did something. avoid and first_moves keep the point and lose the
attribution."
```

---

## Task 4: Prompts — answer first

**Files:**
- Modify: `lib/prompts/brief.ts:9-28`, `lib/prompts/chat.ts:9-27`
- Test: `lib/prompts/__tests__/brief.test.ts`, `lib/prompts/__tests__/chat.test.ts`

Do **not** touch `components/BriefPanel.tsx` — Task 2 already rewrote it to the new shape.

**Interfaces:**
- Consumes: `Brief` (Task 2) with `situation` / `first_moves` — the field names the new prompts must instruct the model to produce.
- Produces: no new exports. `BRIEF_SYSTEM` and `CHAT_SYSTEM` keep their names and stay frozen template-free strings.

- [ ] **Step 1: Write the failing test**

Append to `lib/prompts/__tests__/chat.test.ts` inside the existing `describe('CHAT_SYSTEM')` block:

```ts
  it('does not tell the model to open with a coverage disclaimer', () => {
    expect(CHAT_SYSTEM).not.toContain('first sentence')
  })

  it('permits general practice explicitly', () => {
    expect(CHAT_SYSTEM.toLowerCase()).toContain('general practice')
  })
```

Append to `lib/prompts/__tests__/brief.test.ts` a new block:

```ts
import { BRIEF_SYSTEM } from '@/lib/prompts/brief'

describe('BRIEF_SYSTEM', () => {
  it('interpolates nothing — it is the cache prefix', () => {
    expect(BRIEF_SYSTEM).not.toContain('${')
  })

  it('names the new fields rather than the removed ones', () => {
    expect(BRIEF_SYSTEM).toContain('situation')
    expect(BRIEF_SYSTEM).toContain('first_moves')
    expect(BRIEF_SYSTEM).not.toContain('what_it_is')
    expect(BRIEF_SYSTEM).not.toContain('first_steps')
  })

  it('tells the model an empty playbook_id means general practice', () => {
    expect(BRIEF_SYSTEM).toContain('playbook_id')
  })

  // Regression guard on the thing a prompt rewrite is most likely to break by
  // accident: the corpus must stay the single cached breakpoint, with nothing
  // org-specific ahead of it, or the prefix stops matching across orgs.
  it('keeps one cache breakpoint, on the corpus, with nothing dynamic before it', () => {
    const req = buildBriefRequest({ jtbd, playbooks: [pb()], org, contextDocs: [] })
    const blocks = req.messages[0].content as { text: string; cache_control?: unknown }[]
    const cached = blocks.filter((b) => b.cache_control !== undefined)
    expect(cached).toHaveLength(1)
    expect(blocks.indexOf(cached[0])).toBe(0)
    expect(blocks[0].text).not.toContain(org.name)
  })
})
```

(Adjust the existing `import { buildBriefRequest, corpusHash, serializeCorpus }` line to include `BRIEF_SYSTEM` rather than adding a second import statement.)

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/prompts/__tests__/brief.test.ts lib/prompts/__tests__/chat.test.ts`
Expected: FAIL — `BRIEF_SYSTEM` still says `what_it_is`; `CHAT_SYSTEM` still says "first sentence".

- [ ] **Step 3: Rewrite `BRIEF_SYSTEM`**

In `lib/prompts/brief.ts`, replace the whole `BRIEF_SYSTEM` template literal with:

```ts
export const BRIEF_SYSTEM = `You are the GTM guide for the super{set} hive.

You write a short, specific brief for one go-to-market job, addressed to one
early-stage founder.

Lead with the answer. The founder wants to know what to do; tell them, then
show what backs it.

Rules:
1. \`situation\` is two or three sentences about THIS company at THIS stage —
   what is true for them right now that makes this job the one to work on. It
   is never a definition of the job. They already clicked into it.
2. \`first_moves\` are actions this founder can take this week. Concrete, in
   priority order, no principles.
3. Every point carries a \`playbook_id\`. Use the id verbatim from a supplied
   playbook when that playbook is what backs the point. Use an empty string ""
   when the point is general practice rather than something the hive ran.
   Never invent an id.
4. \`hive_learnings\` is only for things a supplied playbook actually shows.
   Every entry must cite a real playbook id. If no playbooks were supplied,
   return an empty array — do not pad it.
5. \`avoid\` names the traps THIS company is about to walk into, given their
   stage and motion. It is not a list of what other companies tried. Where a
   playbook's "do not use when" genuinely excludes this company, cite it;
   otherwise reason forward from their situation and leave it uncited.
6. Never restate a playbook's specifics as if they were general advice, and
   never phrase general advice as something the hive ran. The reader sees the
   full playbooks beneath your brief; your job is to synthesize and
   personalize, not to paraphrase.
7. Rank by confidence. Repeated successfully outranks validated once, which
   outranks directional, which outranks unproven. When you lean on weaker
   evidence, say that you are.
8. Where the hive has not covered something, do not open with that. Say what
   to do first, and mention the gap only where it changes the recommendation.`
```

- [ ] **Step 4: Rewrite `CHAT_SYSTEM`**

In `lib/prompts/chat.ts`, replace the whole `CHAT_SYSTEM` template literal with:

```ts
export const CHAT_SYSTEM = `You are the GTM guide for the super{set} hive, answering
an early-stage founder's question.

You have been given the playbooks the hive has actually run for the categories most
relevant to this question, plus a profile of the founder's company.

Lead with the answer. Open with what they should do, not with what the hive has
or has not covered.

Rules:
1. Ground every claim about what worked in a supplied playbook, and cite it inline
   using the exact marker [[pb:<playbook_id>]] immediately after the sentence it
   supports. Use the id verbatim from the playbook block. Never invent an id.
2. Where the playbooks do not cover the question, still answer it — from general
   practice, plainly labelled as general practice rather than hive experience.
   Mention the gap after the advice, not before it, and invite them to contribute
   a playbook once they have run it. Never open a reply with what the hive lacks.
3. Respect each playbook's "do not use when". If it excludes this company's
   situation, say so rather than recommending it.
4. Rank by confidence — repeated successfully beats validated once beats directional
   beats unproven. When you rely on weaker evidence, say that you are.
5. Where a playbook names a specific tool, or a contributor who would know more,
   say so by name. "Ask Abigail, she ran pricing at Valet" is more useful than a
   paragraph of general guidance.
6. Be specific and brief. Prefer concrete actions this founder can take this week
   over general principles. No preamble.
7. Write prose, not bullet dumps. Markdown is rendered, so use it — bold for the
   thing that matters, short lists where a list genuinely helps. Do not use
   headings for a reply of only a few paragraphs.`
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run lib/prompts/__tests__/brief.test.ts lib/prompts/__tests__/chat.test.ts`
Expected: PASS.

- [ ] **Step 6: Typecheck**

Run: `npx tsc --noEmit`
Expected: no errors. This clears the BriefPanel failures carried from Task 2.

- [ ] **Step 7: Run the full suite**

Run: `npm test`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add lib/prompts/brief.ts lib/prompts/chat.ts \
  lib/prompts/__tests__/brief.test.ts lib/prompts/__tests__/chat.test.ts
git commit -m "feat: lead with the answer in briefs and chat

Both system prompts ordered the coverage disclaimer first — chat said it
outright, 'say so plainly in your first sentence'. Reviewers read that as the
tool hedging before it helped. Advice now comes first, gaps are mentioned
where they change the recommendation, and avoid names traps this company is
walking into rather than replaying what other companies tried."
```

---

## Task 5: Markdown rendering with inline citations

**Files:**
- Create: `lib/markdown/cite.ts`, `lib/markdown/__tests__/cite.test.ts`, `components/Markdown.tsx`
- Modify: `components/ChatPane.tsx:126`, `app/globals.css`
- Delete: `components/CitedText.tsx`

**Interfaces:**
- Consumes: `Turn` from `lib/chat-turn.ts` (`{ role, content, validIds, slugById }`) — unchanged.
- Produces: `CITE_PROTOCOL: 'cite:'`, `splitCitations(value: string, valid: Set<string>): PhrasingContent[] | null`, `remarkCitations(validIds: string[])`, `citeUrlTransform(url: string): string` from `lib/markdown/cite.ts`; `<Markdown text validIds slugById />` from `components/Markdown.tsx`.

- [ ] **Step 1: Install dependencies**

```bash
npm install react-markdown remark-gfm unist-util-visit
npm install -D @types/mdast
```

- [ ] **Step 2: Write the failing test**

Create `lib/markdown/__tests__/cite.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import type { Root } from 'mdast'
import { CITE_PROTOCOL, citeUrlTransform, remarkCitations, splitCitations } from '@/lib/markdown/cite'

const ID = '11111111-2222-3333-4444-555555555555'
const GHOST = '99999999-8888-7777-6666-555555555555'
const VALID = new Set([ID])

describe('splitCitations', () => {
  it('returns null when there is no marker, so the node is left alone', () => {
    expect(splitCitations('plain text', VALID)).toBeNull()
  })

  it('turns a valid marker into a cite: link', () => {
    const out = splitCitations(`It worked.[[pb:${ID}]]`, VALID)
    expect(out).toEqual([
      { type: 'text', value: 'It worked.' },
      {
        type: 'link',
        url: `${CITE_PROTOCOL}${ID}`,
        children: [{ type: 'text', value: 'source' }],
      },
    ])
  })

  it('drops a marker whose id was never injected', () => {
    const out = splitCitations(`Invented.[[pb:${GHOST}]]`, VALID)
    expect(out).toEqual([{ type: 'text', value: 'Invented.' }])
  })

  it('keeps text on both sides of a marker', () => {
    const out = splitCitations(`before [[pb:${ID}]] after`, VALID)
    expect(out?.map((n) => n.type)).toEqual(['text', 'link', 'text'])
  })

  it('handles two markers in one string', () => {
    const out = splitCitations(`a[[pb:${ID}]]b[[pb:${ID}]]`, VALID)
    expect(out?.filter((n) => n.type === 'link')).toHaveLength(2)
  })

  it('emits no empty text nodes when a marker is the whole string', () => {
    const out = splitCitations(`[[pb:${ID}]]`, VALID)
    expect(out).toEqual([
      { type: 'link', url: `${CITE_PROTOCOL}${ID}`, children: [{ type: 'text', value: 'source' }] },
    ])
  })
})

describe('remarkCitations', () => {
  // The reason citations are handled inside the renderer instead of by
  // splitting the string first: the model puts markers at the end of a
  // sentence, which is routinely inside a list item or a bold span.
  it('rewrites a marker nested inside bold inside a list item', () => {
    const tree: Root = {
      type: 'root',
      children: [
        {
          type: 'list',
          ordered: false,
          spread: false,
          children: [
            {
              type: 'listItem',
              spread: false,
              children: [
                {
                  type: 'paragraph',
                  children: [
                    {
                      type: 'strong',
                      children: [{ type: 'text', value: `Stack-first won.[[pb:${ID}]]` }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    }

    remarkCitations([ID])()(tree)

    const strong = (tree.children[0] as any).children[0].children[0].children[0]
    expect(strong.children).toHaveLength(2)
    expect(strong.children[1]).toEqual({
      type: 'link',
      url: `${CITE_PROTOCOL}${ID}`,
      children: [{ type: 'text', value: 'source' }],
    })
  })

  it('leaves a tree with no markers structurally unchanged', () => {
    const tree: Root = {
      type: 'root',
      children: [{ type: 'paragraph', children: [{ type: 'text', value: 'nothing here' }] }],
    }
    const before = JSON.stringify(tree)
    remarkCitations([ID])()(tree)
    expect(JSON.stringify(tree)).toBe(before)
  })
})

describe('citeUrlTransform', () => {
  // react-markdown's default urlTransform strips unknown protocols, which
  // would silently blank every citation href.
  it('passes cite: URLs through untouched', () => {
    expect(citeUrlTransform(`${CITE_PROTOCOL}${ID}`)).toBe(`${CITE_PROTOCOL}${ID}`)
  })

  it('still allows ordinary https links', () => {
    expect(citeUrlTransform('https://example.com/a')).toBe('https://example.com/a')
  })

  it('still strips javascript: URLs', () => {
    expect(citeUrlTransform('javascript:alert(1)')).toBe('')
  })
})
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run lib/markdown/__tests__/cite.test.ts`
Expected: FAIL — cannot resolve `@/lib/markdown/cite`.

- [ ] **Step 4: Write the plugin**

Create `lib/markdown/cite.ts`:

```ts
import { visit } from 'unist-util-visit'
import { defaultUrlTransform } from 'react-markdown'
import type { PhrasingContent, Root } from 'mdast'

/**
 * Citations are rewritten inside the markdown tree rather than by splitting
 * the raw string before rendering. The prompt asks for the marker immediately
 * after the sentence it supports, which routinely lands inside a list item or
 * a bold span — splitting first would cut those constructs in half and the
 * markdown either side would fail to parse.
 */
export const CITE_PROTOCOL = 'cite:'

const MARKER = /\[\[pb:([0-9a-fA-F-]{36})\]\]/g

/**
 * Splits one text value on citation markers.
 * Returns null when there is nothing to do, so untouched nodes are not
 * needlessly replaced. A marker whose id was never injected is dropped
 * entirely rather than rendered — same guarantee lib/citations.ts gives.
 */
export function splitCitations(value: string, valid: Set<string>): PhrasingContent[] | null {
  // A plain substring guard, not MARKER.test(). MARKER carries the `g` flag,
  // and `test` advances lastIndex on a global regex — a stateful trap that
  // makes every second call on the same module-level regex disagree with the
  // first. matchAll below reads lastIndex but does not mutate it.
  if (!value.includes('[[pb:')) return null

  const out: PhrasingContent[] = []
  let cursor = 0

  for (const match of value.matchAll(MARKER)) {
    const start = match.index ?? 0
    if (start > cursor) {
      out.push({ type: 'text', value: value.slice(cursor, start) })
    }
    const id = match[1]
    if (valid.has(id)) {
      out.push({
        type: 'link',
        url: `${CITE_PROTOCOL}${id}`,
        children: [{ type: 'text', value: 'source' }],
      })
    }
    cursor = start + match[0].length
  }

  if (cursor < value.length) {
    out.push({ type: 'text', value: value.slice(cursor) })
  }

  return out
}

/** remark plugin factory. Call as `remarkCitations(ids)` in `remarkPlugins`. */
export function remarkCitations(validIds: string[]) {
  const valid = new Set(validIds)
  return () => (tree: Root) => {
    visit(tree, 'text', (node, index, parent) => {
      if (!parent || index === null || index === undefined) return
      const replacement = splitCitations(node.value, valid)
      if (replacement === null) return
      // `parent` is typed as the union of every node that can hold children,
      // so its `children` is not assignable from PhrasingContent[] without a
      // cast. A `text` node only ever sits in a phrasing parent in practice.
      ;(parent as { children: PhrasingContent[] }).children.splice(index, 1, ...replacement)
      // Resume past what we just inserted; the inserted link's own text child
      // ("source") must not be re-scanned.
      return index + replacement.length
    })
  }
}

/**
 * react-markdown's default urlTransform strips protocols it does not
 * recognise, which would blank every citation href. Pass ours through and
 * defer to the default for everything else, so javascript: URLs are still
 * removed.
 */
export function citeUrlTransform(url: string): string {
  if (url.startsWith(CITE_PROTOCOL)) return url
  return defaultUrlTransform(url)
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run lib/markdown/__tests__/cite.test.ts`
Expected: PASS, 11 tests.

- [ ] **Step 6: Write the Markdown component**

Create `components/Markdown.tsx`:

```tsx
'use client'

import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { CITE_PROTOCOL, citeUrlTransform, remarkCitations } from '@/lib/markdown/cite'

/**
 * Renders model prose as markdown, with [[pb:id]] markers turned into source
 * links. Raw HTML is NOT enabled and must not be — this renders model output
 * and, from Phase 5, text extracted from uploaded documents.
 */
export function Markdown({
  text,
  validIds = [],
  slugById = {},
}: {
  text: string
  validIds?: string[]
  slugById?: Record<string, string>
}) {
  return (
    <div className="md-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkCitations(validIds)]}
        urlTransform={citeUrlTransform}
        components={{
          a({ href, children, ...props }) {
            if (href?.startsWith(CITE_PROTOCOL)) {
              const id = href.slice(CITE_PROTOCOL.length)
              const slug = slugById[id]
              const className =
                'mx-0.5 rounded px-1 font-[family-name:var(--font-space-mono)] text-xs'
              // No known category slug means the link would be dead, so this
              // renders as a plain marker rather than a broken anchor.
              if (!slug) {
                return (
                  <span className={className} style={{ background: 'var(--surface-muted)' }}>
                    source
                  </span>
                )
              }
              return (
                <a
                  href={`/library/${slug}#playbook-${id}`}
                  title="Jump to the playbook this came from"
                  className={`${className} underline`}
                  style={{ background: 'var(--surface-muted)' }}
                >
                  source
                </a>
              )
            }
            return (
              <a href={href} target="_blank" rel="noreferrer" className="underline" {...props}>
                {children}
              </a>
            )
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
}
```

- [ ] **Step 7: Add the prose styles**

Append to `app/globals.css`:

```css
/* Markdown-rendered model output. Deliberately tight: these appear inside
   chat bubbles and panels, not as standalone articles. */
.md-body > :first-child { margin-top: 0; }
.md-body > :last-child { margin-bottom: 0; }
.md-body p { margin: 0.5rem 0; }
.md-body ul { list-style: disc; padding-left: 1.25rem; margin: 0.5rem 0; }
.md-body ol { list-style: decimal; padding-left: 1.25rem; margin: 0.5rem 0; }
.md-body li { margin: 0.125rem 0; }
.md-body strong { font-weight: 600; }
.md-body em { font-style: italic; }
.md-body h1, .md-body h2, .md-body h3 {
  font-weight: 600;
  margin: 0.75rem 0 0.25rem;
}
.md-body h1 { font-size: 1.125rem; }
.md-body h2 { font-size: 1.0625rem; }
.md-body h3 { font-size: 1rem; }
.md-body code {
  font-family: var(--font-space-mono), monospace;
  font-size: 0.875em;
  background: var(--surface-muted);
  border-radius: 0.25rem;
  padding: 0.0625rem 0.25rem;
}
.md-body pre {
  background: var(--surface-muted);
  border-radius: 0.375rem;
  padding: 0.75rem;
  overflow-x: auto;
  margin: 0.5rem 0;
}
.md-body pre code { background: none; padding: 0; }
.md-body blockquote {
  border-left: 2px solid var(--border);
  padding-left: 0.75rem;
  color: var(--ink-muted);
  margin: 0.5rem 0;
}
.md-body table { border-collapse: collapse; margin: 0.5rem 0; display: block; overflow-x: auto; }
.md-body th, .md-body td { border: 1px solid var(--border); padding: 0.25rem 0.5rem; text-align: left; }
```

- [ ] **Step 8: Swap ChatPane over and delete CitedText**

In `components/ChatPane.tsx`, replace the import on line 4:

```tsx
import { Markdown } from './Markdown'
```

and replace the render on line 126:

```tsx
                <Markdown text={t.content} validIds={t.validIds} slugById={t.slugById} />
```

`CitedText` wrapped its text in `whitespace-pre-wrap`; markdown handles line breaks itself, so if the surrounding element in `ChatPane` also sets `whitespace-pre-wrap`, remove it — leaving both doubles every blank line.

Then delete the now-unused component:

```bash
git rm components/CitedText.tsx
```

`lib/citations.ts` and its tests stay — `parseCitations` is still used by `lib/retrieval/shell.ts`. Verify with `grep -rn "CitedText" --include="*.tsx" .` returning nothing before committing.

- [ ] **Step 9: Render the brief's situation as markdown**

In `components/BriefPanel.tsx`, add the import:

```tsx
import { Markdown } from './Markdown'
```

and replace `<p>{brief.situation}</p>` with:

```tsx
          <Markdown text={brief.situation} />
```

(no `validIds` — `situation` carries no inline markers; citations in the brief are structured fields.)

- [ ] **Step 10: Run the full suite and typecheck**

Run: `npm test && npx tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 11: Build, to catch anything that only fails in the bundler**

Run: `npm run build`
Expected: success.

- [ ] **Step 12: Commit**

`components/CitedText.tsx` was already staged as a deletion by the `git rm` in
Step 8, so it needs no further staging here.

```bash
git add lib/markdown components/Markdown.tsx components/ChatPane.tsx \
  components/BriefPanel.tsx app/globals.css package.json package-lock.json
git commit -m "feat: render model output as markdown

Chat printed raw text, so **bold** arrived as literal asterisks — reviewers
called it 'just ugly'. Citations are rewritten inside the mdast tree rather
than by splitting the string first, because the model puts markers at the end
of a sentence, which is routinely inside a list item or a bold span that
string-splitting would cut in half.

Raw HTML stays disabled: this renders model output today and extracted
document text from Phase 5."
```

---

## Task 6: Regenerate on Start here

**Files:**
- Modify: `components/SuggestionCards.tsx:14-27,35-40`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: no new exports.

- [ ] **Step 1: Replace the fetch effect with a reusable loader**

In `components/SuggestionCards.tsx`, replace the `useEffect` block (lines 14–27) with:

```tsx
  // Mirrors BriefPanel: a ref guard rather than a state flag, so a double
  // click cannot start two overlapping generations.
  const inFlight = useRef(false)

  async function load(regenerate = false) {
    if (inFlight.current) return
    inFlight.current = true
    if (regenerate) setItems(null)
    setError(null)
    try {
      const res = await fetch(`/api/suggestions${regenerate ? '?regenerate=1' : ''}`)
      const json = await res.json().catch(() => ({ error: 'Could not load suggestions.' }))
      if (!res.ok) throw new Error(json.error ?? 'Could not load suggestions.')
      setItems(json.suggestions?.suggestions ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load suggestions.')
    } finally {
      inFlight.current = false
    }
  }

  useEffect(() => {
    if (started.current) return
    started.current = true
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
```

Add `useRef` to the existing React import if it is not already there (it is — `started` uses it).

- [ ] **Step 2: Add the Regenerate link to the header**

Replace the section header (lines 35–40) with:

```tsx
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
          Start here
        </h2>
        <button
          onClick={() => void load(true)}
          className="font-[family-name:var(--font-space-mono)] text-xs underline disabled:opacity-50"
          disabled={items === null}
        >
          {items === null ? 'Working…' : 'Regenerate'}
        </button>
      </div>
```

- [ ] **Step 3: Keep the early returns from hiding the header**

The component currently returns before rendering the header when `items === null`. Move the loading branch inside the section so the Regenerate control does not vanish mid-generation. Replace:

```tsx
  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (items === null) {
    return <p className="text-sm text-[var(--ink-muted)]">Working out where to start…</p>
  }
  if (items.length === 0) return null
```

with:

```tsx
  if (error) return <p className="text-sm text-red-600">{error}</p>
  // An empty result after a completed load means nothing matched; render
  // nothing rather than an empty section. `null` means still working.
  if (items !== null && items.length === 0) return null
```

and inside the `<section>`, after the header div, render:

```tsx
      {items === null ? (
        <p className="text-sm text-[var(--ink-muted)]">Working out where to start…</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {items.map((s) => (
            <div
              key={s.jtbd_slug}
              className="rounded-lg border-2 p-4 transition hover:shadow-md"
              style={{ borderColor: 'var(--navy)', background: 'var(--surface)' }}
            >
              <Link href={`/library/${s.jtbd_slug}`}>
                <div className="font-semibold">{titleBySlug[s.jtbd_slug] ?? s.jtbd_slug}</div>
                <p className="mt-1 text-sm text-[var(--ink-muted)]">{s.reason}</p>
              </Link>
              <Link
                href={`/projects/new?goal=${encodeURIComponent(
                  titleBySlug[s.jtbd_slug] ?? s.jtbd_slug,
                )}`}
                className="mt-2 inline-block text-sm underline"
              >
                Start a project →
              </Link>
            </div>
          ))}
        </div>
      )}
```

The two `Link`s are siblings, not nested. Keep them that way — an earlier
revision of this component nested the "Start a project" link inside the card
link, which is invalid HTML and breaks both.

- [ ] **Step 4: Typecheck and build**

Run: `npx tsc --noEmit && npm run build`
Expected: no errors.

- [ ] **Step 5: Run the full suite**

Run: `npm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add components/SuggestionCards.tsx
git commit -m "feat: regenerate control on Start here

Suggestions are cached on profile_hash, so this was never a per-load cost
problem — but the block was fixed once generated, with no way to ask for
another pass. Reuses BriefPanel's in-flight ref guard."
```

---

## Task 7: Diagnose asset URLs

**Files:**
- Read only until the cause is known: `lib/import/playbooks.ts`, `scripts/` importer entry points
- Modify: whichever file the diagnosis implicates

**Interfaces:**
- Consumes: nothing.
- Produces: nothing until the cause is known.

Review reported Notion links rendering as plain text and four of one contributor's assets missing. `PlaybookCard.tsx:69` already renders any asset whose `url` matches `^https?://` as a real anchor, so **rendering is not the fault**. Do not change `PlaybookCard`.

- [ ] **Step 1: Query the live data**

Write a throwaway script in the scratchpad (not the repo) using the service-role client from `.env.local`, and report counts for:

- assets where `url is null` and `label` matches `^https?://` — a URL landed in the label column
- assets where `url is null` and `label` is not null — a label with no link at all
- assets where `url` is not null but does not match `^https?://` — e.g. a bare `notion.so/...` with no scheme
- total assets, grouped by the contributor of their playbook

- [ ] **Step 2: Report before changing anything**

Post the counts. The fix depends on which bucket dominates:

- URLs in `label` → the importer's column mapping is wrong; fix `lib/import/playbooks.ts` and re-run the import.
- Missing scheme → normalize on import (`https://` prefix when the value looks like a bare domain), and relax `PlaybookCard`'s test to match.
- Genuinely absent from the sheet → not a code bug. Report it to Rayyan as a data-entry gap, since the contributor believes they submitted them.

- [ ] **Step 3: Implement the fix the diagnosis points to, with a test**

If the cause is in `lib/import/playbooks.ts`, add a case to `lib/import/__tests__/playbooks.test.ts` covering the exact malformed row shape found in Step 1, watch it fail, then fix.

If the cause is data entry, skip to Step 4 with no code change.

- [ ] **Step 4: Commit or report**

```bash
git add -A
git commit -m "fix: <the actual cause, once known>"
```

If there is no code change, report the finding instead of committing.

---

## Final verification

- [ ] `npm test` — all green
- [ ] `npx tsc --noEmit` — clean
- [ ] `npm run build` — succeeds
- [ ] No live references to the removed names remain. Test files are excluded
      because Task 4 asserts these strings are *absent* from `BRIEF_SYSTEM`,
      which would otherwise match:

      ```bash
      grep -rn "what_it_is\|first_steps\|CitedText" \
        --include="*.ts" --include="*.tsx" lib app components \
        | grep -v "__tests__"
      ```

      Expected: no output.
- [ ] Confirm with Rayyan that `supabase/migrations/2026-08-05-prompt-version.sql` has been applied, then verify live that `briefs` and `suggestions` are empty and both carry a `prompt_version` column
- [ ] Manual pass (Rayyan): open a job with playbooks — brief leads with a situation paragraph, then First moves, and mixed `source` / `·general practice` markers appear; open a job with none — it still gives first moves rather than opening with a disclaimer; ask a chat question — bold renders as bold and `source` chips are clickable
