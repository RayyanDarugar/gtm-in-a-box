# GTM-in-a-Box Phase 2a — Dashboard & Discovery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the split-pane dashboard from the design session — a grounded chat pane, ranked suggested actions, and the hive directory that tells a founder who to talk to.

**Architecture:** Chat classifies each question to 1–2 Jobs-To-Be-Done with one cheap structured call, injects those jobs' playbooks under a `cache_control` breakpoint, and streams an answer that cites playbooks inline as `[[pb:<uuid>]]` markers. Suggested actions use a deterministic SQL pre-filter over the org's stage, type, motions and coverage, then one LLM call to rank the survivors. The hive directory is derived entirely from existing playbook data — no new content.

**Tech Stack:** Next.js 16 (App Router) · React 19 · Tailwind 4 · Supabase · `@anthropic-ai/sdk` · Zod 4 · Vitest

**Spec:** `docs/superpowers/specs/2026-08-03-gtm-in-a-box-design.md` (§7.4, §7.5, §7.7)
**Phase 1 plan (for context on existing modules):** `docs/superpowers/plans/2026-08-03-gtm-in-a-box-foundation.md`

## Global Constraints

- **Model is `claude-sonnet-5`,** read from `MODEL` in `lib/prompts/model.ts`. Never hardcode a model string.
- **Never pass `temperature`, `top_p`, or `top_k`** — Sonnet 5 rejects non-default values with a 400.
- **Never pass a `thinking` parameter** — adaptive thinking is on by default.
- **Stream every Anthropic call.** `max_tokens` caps thinking plus response text together.
- **`output_config: { effort: 'high' }`** on every call path, using the existing `EFFORT` map.
- **Prompt block order is `system → corpus → org context → task`,** with the single `cache_control` breakpoint on the corpus block and nothing volatile before it. This is a correctness requirement — a leak of per-org or per-question data into the corpus block silently destroys the cache hit rate with no error and no failing test.
- **Playbooks with `status = 'needs_review'` must never enter an LLM prompt.** Always retrieve through `getPlaybooksForJtbd`, which filters to published.
- **Every route returns JSON on every failure path.** Never let a route throw — the client does `res.json()` and an HTML 500 surfaces as "Unexpected end of JSON input".
- **`SUPABASE_SERVICE_ROLE_KEY` is server-only** and must not be used in this plan at all. Every query here is tenant-scoped and goes through the request-scoped anon client so RLS applies.
- **Enum values are exactly** — `stage`: `pre_idea_concept` | `early_build_prelaunch` | `launched_early_traction` | `scaling`; `company_type`: `b2b_saas` | `consumer` | `dev_tool_infra` | `other`; `confidence`: `unproven` | `directional` | `validated_once` | `repeated_successfully`.
- **Commit after every task.** Conventional commit prefixes (`feat:`, `test:`, `chore:`).

## Existing modules this plan builds on

Do not re-implement any of these:

| Module | Exports you will use |
|---|---|
| `lib/prompts/model.ts` | `MODEL`, `EFFORT`, `MAX_TOKENS`, `CallPath` |
| `lib/prompts/brief.ts` | `serializeCorpus(jtbd, playbooks)`, `corpusHash(jtbd, playbooks)`, `profileHash(org, contextDocs)` |
| `lib/prompts/schemas.ts` | `briefSchema`, `briefJsonSchema`, `type Brief` |
| `lib/retrieval/jtbd.ts` | `getJtbdList(db)`, `getJtbdBySlug(db, slug)`, `getPlaybooksForJtbd(db, jtbdId)`, `JtbdSummary`, `PLAYBOOK_SELECT`, `mapPlaybookRow` |
| `lib/anthropic.ts` | `getAnthropicClient()`, `briefRequestParams(args)` |
| `lib/supabase/server.ts` | async `createServerClient()` |
| `lib/types.ts` | `Jtbd`, `Org`, `Playbook`, `PlaybookWithRelations`, `Contributor`, `Confidence`, `MOTIONS`, `STAGES`, `COMPANY_TYPES` |
| `lib/brand.ts` | `CONFIDENCE_TOKENS`, `CONFIDENCE_ORDER`, `confidenceRank` |
| `components/` | `ConfidenceBadge`, `JtbdCard`, `PlaybookCard`, `BriefPanel` |

Live data at time of writing: 16 jtbd rows (15 library + 1 `uncategorized`), 34 playbooks (24 published / 10 quarantined), 9 companies, 5 contributors, 0 guides.

---

## File Structure

```
lib/prompts/
  classify.ts        question → 1-2 jtbd slugs (pure prompt assembly + schema)
  chat.ts            chat system prompt, multi-JTBD corpus, cache-safe assembly
  suggestions.ts     suggestion prompt + schema
lib/retrieval/
  hive.ts            contributor × jtbd aggregation
  suggest.ts         deterministic pre-filter over org profile + coverage
app/api/
  chat/route.ts              streaming chat, persists to chats/messages
  suggestions/route.ts       cached ranked suggestions
components/
  ChatPane.tsx       streaming chat UI with inline citation rendering
  CitedText.tsx      parses [[pb:<uuid>]] markers into links
  SuggestionCards.tsx
app/hive/page.tsx    contributor directory
app/dashboard/page.tsx  (modified) split pane + suggestions
```

---

### Task 1: Question classification

Routes a free-text question to the 1–2 Jobs-To-Be-Done whose playbooks should be injected. Pure prompt assembly plus a schema; the API call happens in Task 3.

**Files:**
- Create: `lib/prompts/classify.ts`
- Test: `lib/prompts/__tests__/classify.test.ts`

**Interfaces:**
- Consumes: `Jtbd` from `lib/types.ts`
- Produces:
  - `CLASSIFY_SYSTEM: string`
  - `classifySchema` (Zod) and `classifyJsonSchema` (JSON Schema for `output_config.format`)
  - `type Classification = { jtbd_slugs: string[]; no_match: boolean }`
  - `buildClassifyRequest(jtbds: Jtbd[], question: string): { system: string; messages: [...] }`
  - `resolveClassification(c: Classification, jtbds: Jtbd[]): Jtbd[]`

- [ ] **Step 1: Write the failing test**

Create `lib/prompts/__tests__/classify.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  buildClassifyRequest,
  classifyJsonSchema,
  classifySchema,
  resolveClassification,
} from '@/lib/prompts/classify'
import type { Jtbd } from '@/lib/types'

function jtbd(slug: string, title: string, order: number): Jtbd {
  return {
    id: `id-${slug}`,
    slug,
    title,
    so_that: `so that ${title}`,
    stage_group: 'Pipeline',
    sort_order: order,
    guide_md: null,
  }
}

const JTBDS = [
  jtbd('icp-definition-and-segmentation', 'ICP definition and segmentation', 2),
  jtbd('outbound-list-building', 'Outbound: list building and account research', 11),
  jtbd('measurement', 'Measurement', 15),
]

describe('classifySchema', () => {
  it('accepts one or two slugs', () => {
    expect(classifySchema.parse({ jtbd_slugs: ['measurement'], no_match: false }).jtbd_slugs)
      .toEqual(['measurement'])
    expect(
      classifySchema.parse({ jtbd_slugs: ['measurement', 'outbound-list-building'], no_match: false })
        .jtbd_slugs,
    ).toHaveLength(2)
  })

  it('rejects more than two slugs — injecting more would blow the corpus up', () => {
    expect(() =>
      classifySchema.parse({ jtbd_slugs: ['a', 'b', 'c'], no_match: false }),
    ).toThrow()
  })

  it('allows an empty slug list when nothing matches', () => {
    expect(() => classifySchema.parse({ jtbd_slugs: [], no_match: true })).not.toThrow()
  })
})

describe('classifyJsonSchema', () => {
  it('sets additionalProperties false as structured outputs require', () => {
    expect(classifyJsonSchema.additionalProperties).toBe(false)
  })

  it('declares both fields required', () => {
    expect(classifyJsonSchema.required).toEqual(['jtbd_slugs', 'no_match'])
  })
})

describe('buildClassifyRequest', () => {
  const req = buildClassifyRequest(JTBDS, 'how do I build a target list?')

  it('lists every candidate slug so the model can only pick a real one', () => {
    const text = (req.messages[0].content as { text: string }[])
      .map((b) => b.text)
      .join('\n')
    for (const j of JTBDS) expect(text).toContain(j.slug)
  })

  it('includes the question', () => {
    const text = (req.messages[0].content as { text: string }[])
      .map((b) => b.text)
      .join('\n')
    expect(text).toContain('how do I build a target list?')
  })

  it('puts the stable catalog before the volatile question', () => {
    const blocks = req.messages[0].content as { text: string }[]
    const catalogIndex = blocks.findIndex((b) => b.text.includes('measurement'))
    const questionIndex = blocks.findIndex((b) => b.text.includes('target list'))
    expect(catalogIndex).toBeLessThan(questionIndex)
  })
})

describe('resolveClassification', () => {
  it('maps slugs back to the real jtbd objects', () => {
    const out = resolveClassification(
      { jtbd_slugs: ['measurement'], no_match: false },
      JTBDS,
    )
    expect(out).toHaveLength(1)
    expect(out[0].id).toBe('id-measurement')
  })

  it('silently drops a slug the model invented', () => {
    const out = resolveClassification(
      { jtbd_slugs: ['measurement', 'not-a-real-slug'], no_match: false },
      JTBDS,
    )
    expect(out.map((j) => j.slug)).toEqual(['measurement'])
  })

  it('returns an empty array on no_match', () => {
    expect(resolveClassification({ jtbd_slugs: [], no_match: true }, JTBDS)).toEqual([])
  })

  it('deduplicates repeated slugs', () => {
    const out = resolveClassification(
      { jtbd_slugs: ['measurement', 'measurement'], no_match: false },
      JTBDS,
    )
    expect(out).toHaveLength(1)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/prompts/__tests__/classify.test.ts`
Expected: FAIL — `Cannot find module '@/lib/prompts/classify'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/prompts/classify.ts`:

```ts
import { z } from 'zod'
import type { Jtbd } from '@/lib/types'

/** Frozen — nothing interpolated. This is a cache prefix. */
export const CLASSIFY_SYSTEM = `You route a founder's go-to-market question to the
job-to-be-done categories whose documented playbooks would help answer it.

Rules:
1. Pick at most two categories. Two only when the question genuinely spans both.
2. Pick by what the question is ASKING FOR, not by surface keyword overlap.
3. If no category is a reasonable fit, set no_match true and return an empty list.
   Do not force a weak match — a wrong category injects irrelevant playbooks and
   produces a worse answer than admitting the gap.
4. Return only slugs from the supplied catalog. Never invent one.`

export const classifySchema = z.object({
  jtbd_slugs: z.array(z.string()).max(2),
  no_match: z.boolean(),
})

export type Classification = z.infer<typeof classifySchema>

export const classifyJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['jtbd_slugs', 'no_match'],
  properties: {
    jtbd_slugs: { type: 'array', items: { type: 'string' } },
    no_match: { type: 'boolean' },
  },
} as const

export function buildClassifyRequest(jtbds: Jtbd[], question: string) {
  const catalog = jtbds
    .map((j) => `- ${j.slug} — ${j.title}. ${j.so_that}`)
    .join('\n')

  return {
    system: CLASSIFY_SYSTEM,
    messages: [
      {
        role: 'user' as const,
        content: [
          // Stable across every question — cache this.
          {
            type: 'text' as const,
            text: `# Category catalog\n${catalog}`,
            cache_control: { type: 'ephemeral' as const },
          },
          // Volatile.
          { type: 'text' as const, text: `# Question\n${question}` },
        ],
      },
    ],
  }
}

/** Maps model output back to real rows, dropping anything invented. */
export function resolveClassification(c: Classification, jtbds: Jtbd[]): Jtbd[] {
  if (c.no_match) return []
  const bySlug = new Map(jtbds.map((j) => [j.slug, j]))
  const seen = new Set<string>()
  const out: Jtbd[] = []
  for (const slug of c.jtbd_slugs) {
    const j = bySlug.get(slug)
    if (j && !seen.has(slug)) {
      seen.add(slug)
      out.push(j)
    }
  }
  return out
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/prompts/__tests__/classify.test.ts`
Expected: PASS — 11 tests passed.

- [ ] **Step 5: Commit**

```bash
git add lib/prompts/classify.ts lib/prompts/__tests__/classify.test.ts
git commit -m "feat: add question classification for chat retrieval"
```

---

### Task 2: Chat prompt assembly

**Files:**
- Create: `lib/prompts/chat.ts`
- Test: `lib/prompts/__tests__/chat.test.ts`

**Interfaces:**
- Consumes: `serializeCorpus` from `lib/prompts/brief.ts`; `Jtbd`, `Org`, `PlaybookWithRelations` from `lib/types.ts`
- Produces:
  - `CHAT_SYSTEM: string`
  - `serializeChatCorpus(sections: { jtbd: Jtbd; playbooks: PlaybookWithRelations[] }[]): string`
  - `buildChatRequest(args): { system: string; messages: Anthropic.MessageParam[] }`
  - `type ChatTurn = { role: 'user' | 'assistant'; content: string }`

- [ ] **Step 1: Write the failing test**

Create `lib/prompts/__tests__/chat.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { buildChatRequest, serializeChatCorpus, CHAT_SYSTEM } from '@/lib/prompts/chat'
import type { Jtbd, Org, PlaybookWithRelations } from '@/lib/types'

function jtbd(slug: string): Jtbd {
  return {
    id: `id-${slug}`, slug, title: `Title ${slug}`, so_that: 'so that',
    stage_group: 'Pipeline', sort_order: 1, guide_md: null,
  }
}

function pb(over: Partial<PlaybookWithRelations> = {}): PlaybookWithRelations {
  return {
    id: 'pb-1', source: 'sheet', source_hash: 'h', status: 'published',
    visibility: 'public', contributor_id: 'c1', company_slug: 'checksum',
    jtbd_id: 'id-a', motion_raw: null, one_sentence: 'Find companies by stack.',
    what_we_tried: 'TheirStack then Apollo.', use_when: 'stack-defined segment',
    do_not_use_when: 'high volume', desired_outcome: null, progress_signals: null,
    inputs_required: null, outputs_produced: null, what_worked: null,
    what_did_not_work: null, evidence: null, confidence: 'directional',
    customization: null, owner_reviewed: null, open_questions: null,
    contributor: { id: 'c1', name: 'Thomas Zang', normalized_name: 'thomas zang', email: null, bio: null },
    assets: [], motions: [], ...over,
  }
}

const org: Org = {
  id: 'o1', name: 'Majordomo', slug: 'majordomo',
  description: 'LLM observability.', problem_solved: null, icp: null,
  stage: 'pre_idea_concept', company_type: 'dev_tool_infra',
  target_motions: [], invite_code: 'ABC',
}

describe('CHAT_SYSTEM', () => {
  it('is a frozen constant with no interpolation', () => {
    expect(CHAT_SYSTEM).not.toContain('${')
  })

  it('specifies the inline citation marker format', () => {
    expect(CHAT_SYSTEM).toContain('[[pb:')
  })
})

describe('serializeChatCorpus', () => {
  it('includes each section and its playbook ids', () => {
    const text = serializeChatCorpus([
      { jtbd: jtbd('a'), playbooks: [pb({ id: 'pb-a' })] },
      { jtbd: jtbd('b'), playbooks: [pb({ id: 'pb-b' })] },
    ])
    expect(text).toContain('pb-a')
    expect(text).toContain('pb-b')
  })

  it('states the gap plainly when no sections matched', () => {
    expect(serializeChatCorpus([])).toMatch(/no .*playbooks/i)
  })

  it('excludes needs_review playbooks', () => {
    const text = serializeChatCorpus([
      { jtbd: jtbd('a'), playbooks: [pb({ id: 'ok' }), pb({ id: 'bad', status: 'needs_review' })] },
    ])
    expect(text).toContain('ok')
    expect(text).not.toContain('bad')
  })

  it('is deterministic for the same input', () => {
    const args = [{ jtbd: jtbd('a'), playbooks: [pb({ id: 'x' }), pb({ id: 'y' })] }]
    expect(serializeChatCorpus(args)).toBe(serializeChatCorpus(args))
  })
})

describe('buildChatRequest', () => {
  const req = buildChatRequest({
    sections: [{ jtbd: jtbd('a'), playbooks: [pb()] }],
    org,
    contextDocs: [],
    history: [{ role: 'user', content: 'earlier question' }],
    question: 'how do I build a list?',
  })
  const blocks = req.messages[0].content as { type: string; text: string; cache_control?: unknown }[]

  it('puts the corpus first and marks only it for caching', () => {
    expect(blocks[0].text).toContain('pb-1')
    expect(blocks[0].cache_control).toEqual({ type: 'ephemeral' })
    for (const b of blocks.slice(1)) expect(b.cache_control).toBeUndefined()
  })

  it('keeps the org name out of the cached block', () => {
    expect(blocks[0].text).not.toContain('Majordomo')
  })

  it('keeps prior conversation out of the cached block', () => {
    expect(blocks[0].text).not.toContain('earlier question')
  })

  it('includes the history and the new question after the breakpoint', () => {
    const after = blocks.slice(1).map((b) => b.text).join('\n')
    expect(after).toContain('earlier question')
    expect(after).toContain('how do I build a list?')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/prompts/__tests__/chat.test.ts`
Expected: FAIL — `Cannot find module '@/lib/prompts/chat'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/prompts/chat.ts`:

```ts
import type Anthropic from '@anthropic-ai/sdk'
import { serializeCorpus } from './brief'
import type { Jtbd, Org, PlaybookWithRelations } from '@/lib/types'

export type ChatTurn = { role: 'user' | 'assistant'; content: string }

/** Frozen. Nothing interpolated — this is the cache prefix. */
export const CHAT_SYSTEM = `You are the GTM guide for the super{set} hive, answering
an early-stage founder's question.

You have been given the playbooks the hive has actually run for the categories most
relevant to this question, plus a profile of the founder's company.

Rules:
1. Ground every claim about what worked in a supplied playbook, and cite it inline
   using the exact marker [[pb:<playbook_id>]] immediately after the sentence it
   supports. Use the id verbatim from the playbook block. Never invent an id.
2. If the supplied playbooks do not cover the question, say so plainly in your first
   sentence. Then answer as best you can from general practice, clearly labelled as
   not hive-validated, and invite them to contribute a playbook once they have run it.
   Do not dress up general advice as hive experience.
3. Respect each playbook's "do not use when". If it excludes this company's
   situation, say so rather than recommending it.
4. Rank by confidence — repeated successfully beats validated once beats directional
   beats unproven. When you rely on weaker evidence, say that you are.
5. Be specific and brief. Prefer concrete actions this founder can take this week
   over general principles. No preamble.`

export function serializeChatCorpus(
  sections: { jtbd: Jtbd; playbooks: PlaybookWithRelations[] }[],
): string {
  if (sections.length === 0) {
    return '# Relevant playbooks\n\nNo hive playbooks match this question.'
  }
  return sections.map((s) => serializeCorpus(s.jtbd, s.playbooks)).join('\n\n---\n\n')
}

function serializeOrgBlock(org: Org, contextDocs: string[]): string {
  const lines = [
    '# The company you are advising',
    `Name: ${org.name}`,
    org.description ? `What they do: ${org.description}` : '',
    org.problem_solved ? `Problem they solve: ${org.problem_solved}` : '',
    org.icp ? `ICP: ${org.icp}` : '',
    org.stage ? `Stage: ${org.stage}` : '',
    org.company_type ? `Company type: ${org.company_type}` : '',
    org.target_motions.length ? `GTM motions in mind: ${org.target_motions.join(', ')}` : '',
  ].filter(Boolean)
  if (contextDocs.length) {
    lines.push('', '# Additional context they supplied', ...contextDocs)
  }
  return lines.join('\n')
}

export function buildChatRequest(args: {
  sections: { jtbd: Jtbd; playbooks: PlaybookWithRelations[] }[]
  org: Org
  contextDocs: string[]
  history: ChatTurn[]
  question: string
}): { system: string; messages: Anthropic.MessageParam[] } {
  const corpus = serializeChatCorpus(args.sections)
  const orgBlock = serializeOrgBlock(args.org, args.contextDocs)
  const historyBlock = args.history.length
    ? '# Conversation so far\n' +
      args.history.map((t) => `${t.role === 'user' ? 'Founder' : 'You'}: ${t.content}`).join('\n\n')
    : ''
  const task = `# Their question\n${args.question}`

  const content = [
    // STABLE — identical for every org asking about these same categories.
    { type: 'text' as const, text: corpus, cache_control: { type: 'ephemeral' as const } },
    // VOLATILE — everything below the breakpoint.
    { type: 'text' as const, text: orgBlock },
    ...(historyBlock ? [{ type: 'text' as const, text: historyBlock }] : []),
    { type: 'text' as const, text: task },
  ]

  return {
    system: CHAT_SYSTEM,
    messages: [{ role: 'user', content }],
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/prompts/__tests__/chat.test.ts`
Expected: PASS — 10 tests passed.

- [ ] **Step 5: Commit**

```bash
git add lib/prompts/chat.ts lib/prompts/__tests__/chat.test.ts
git commit -m "feat: add cache-safe chat prompt assembly"
```

---

### Task 3: Citation parsing and validation

The model emits `[[pb:<uuid>]]` inline. This module turns that into renderable segments and — critically — rejects any id that was not actually injected.

**Files:**
- Create: `lib/citations.ts`
- Test: `lib/__tests__/citations.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `type Segment = { kind: 'text'; text: string } | { kind: 'cite'; playbookId: string }`
  - `parseCitations(text: string, validIds: string[]): { segments: Segment[]; invalidIds: string[] }`

- [ ] **Step 1: Write the failing test**

Create `lib/__tests__/citations.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { parseCitations } from '@/lib/citations'

const VALID = ['aaaaaaaa-1111-2222-3333-444444444444', 'bbbbbbbb-1111-2222-3333-444444444444']

describe('parseCitations', () => {
  it('splits text around a citation marker', () => {
    const { segments } = parseCitations(`Do this.[[pb:${VALID[0]}]] Then that.`, VALID)
    expect(segments).toEqual([
      { kind: 'text', text: 'Do this.' },
      { kind: 'cite', playbookId: VALID[0] },
      { kind: 'text', text: ' Then that.' },
    ])
  })

  it('handles plain text with no citations', () => {
    const { segments } = parseCitations('Just prose.', VALID)
    expect(segments).toEqual([{ kind: 'text', text: 'Just prose.' }])
  })

  it('handles several citations in one string', () => {
    const { segments } = parseCitations(`A[[pb:${VALID[0]}]]B[[pb:${VALID[1]}]]`, VALID)
    expect(segments.filter((s) => s.kind === 'cite')).toHaveLength(2)
  })

  it('drops a hallucinated id and reports it', () => {
    const bogus = 'cccccccc-9999-9999-9999-999999999999'
    const { segments, invalidIds } = parseCitations(`Claim.[[pb:${bogus}]]`, VALID)
    expect(segments.some((s) => s.kind === 'cite')).toBe(false)
    expect(invalidIds).toEqual([bogus])
  })

  it('does not leave the raw marker in the rendered text when an id is invalid', () => {
    const bogus = 'cccccccc-9999-9999-9999-999999999999'
    const { segments } = parseCitations(`Claim.[[pb:${bogus}]] More.`, VALID)
    const rendered = segments.map((s) => (s.kind === 'text' ? s.text : '')).join('')
    expect(rendered).not.toContain('[[pb:')
    expect(rendered).toContain('Claim.')
    expect(rendered).toContain('More.')
  })

  it('tolerates a truncated marker mid-stream without throwing', () => {
    const { segments } = parseCitations('Partial answer [[pb:aaaa', VALID)
    expect(segments.length).toBeGreaterThan(0)
    expect(() => segments.map((s) => s)).not.toThrow()
  })

  it('reports each distinct invalid id once', () => {
    const bogus = 'cccccccc-9999-9999-9999-999999999999'
    const { invalidIds } = parseCitations(`A[[pb:${bogus}]]B[[pb:${bogus}]]`, VALID)
    expect(invalidIds).toEqual([bogus])
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/__tests__/citations.test.ts`
Expected: FAIL — `Cannot find module '@/lib/citations'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/citations.ts`:

```ts
export type Segment =
  | { kind: 'text'; text: string }
  | { kind: 'cite'; playbookId: string }

const MARKER = /\[\[pb:([0-9a-fA-F-]{36})\]\]/g

/**
 * Splits assistant text into renderable segments.
 * A marker whose id was not injected into the prompt is DROPPED, not rendered —
 * a hallucinated citation must never appear as a real source link.
 */
export function parseCitations(
  text: string,
  validIds: string[],
): { segments: Segment[]; invalidIds: string[] } {
  const valid = new Set(validIds)
  const segments: Segment[] = []
  const invalid = new Set<string>()

  let cursor = 0
  for (const match of text.matchAll(MARKER)) {
    const start = match.index ?? 0
    if (start > cursor) {
      segments.push({ kind: 'text', text: text.slice(cursor, start) })
    }
    const id = match[1]
    if (valid.has(id)) {
      segments.push({ kind: 'cite', playbookId: id })
    } else {
      invalid.add(id)
    }
    cursor = start + match[0].length
  }

  if (cursor < text.length) {
    segments.push({ kind: 'text', text: text.slice(cursor) })
  }
  if (segments.length === 0) segments.push({ kind: 'text', text: '' })

  return { segments, invalidIds: [...invalid] }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/__tests__/citations.test.ts`
Expected: PASS — 7 tests passed.

- [ ] **Step 5: Commit**

```bash
git add lib/citations.ts lib/__tests__/citations.test.ts
git commit -m "feat: parse and validate inline playbook citations"
```

---

### Task 4: Chat request params

**Files:**
- Modify: `lib/anthropic.ts`
- Test: `lib/__tests__/anthropic.test.ts` (extend the existing file — do not replace it)

**Interfaces:**
- Consumes: `EFFORT`, `MAX_TOKENS`, `MODEL` from `lib/prompts/model.ts`; `classifyJsonSchema` from `lib/prompts/classify.ts`
- Produces: `chatRequestParams(args)`, `classifyRequestParams(args)`

- [ ] **Step 1: Write the failing test**

Append to `lib/__tests__/anthropic.test.ts` (keep every existing test):

```ts
import { chatRequestParams, classifyRequestParams } from '@/lib/anthropic'

const chatArgs = {
  system: 'SYSTEM',
  messages: [
    {
      role: 'user' as const,
      content: [
        { type: 'text' as const, text: 'CORPUS', cache_control: { type: 'ephemeral' as const } },
        { type: 'text' as const, text: 'QUESTION' },
      ],
    },
  ],
}

describe('chatRequestParams', () => {
  const p = chatRequestParams(chatArgs) as Record<string, unknown>

  it('uses the pinned model', () => {
    expect(p.model).toBe('claude-sonnet-5')
  })

  it('never sends sampling parameters', () => {
    expect(p.temperature).toBeUndefined()
    expect(p.top_p).toBeUndefined()
    expect(p.top_k).toBeUndefined()
  })

  it('never sends a thinking parameter', () => {
    expect(p.thinking).toBeUndefined()
  })

  it('requests high effort and does NOT force a json format — chat is prose', () => {
    const oc = p.output_config as Record<string, unknown>
    expect(oc.effort).toBe('high')
    expect(oc.format).toBeUndefined()
  })

  it('passes the message blocks through untouched so caching is preserved', () => {
    expect(p.messages).toBe(chatArgs.messages)
  })
})

describe('classifyRequestParams', () => {
  const p = classifyRequestParams(chatArgs) as Record<string, unknown>

  it('forces the classification json schema', () => {
    const oc = p.output_config as Record<string, unknown>
    expect((oc.format as Record<string, unknown>).type).toBe('json_schema')
  })

  it('uses a small token budget — classification is a short answer', () => {
    expect(p.max_tokens).toBeLessThanOrEqual(2000)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/__tests__/anthropic.test.ts`
Expected: FAIL — `chatRequestParams` is not exported.

- [ ] **Step 3: Write minimal implementation**

Append to `lib/anthropic.ts`:

```ts
import { classifyJsonSchema } from './prompts/classify'

/**
 * Chat is prose, not structured output — no `format`. Citations come back as
 * inline [[pb:<uuid>]] markers which lib/citations.ts parses and validates.
 */
export function chatRequestParams(args: {
  system: string
  messages: Anthropic.MessageParam[]
}) {
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS.chat,
    system: args.system,
    messages: args.messages,
    output_config: { effort: EFFORT.chat },
  }
}

export function classifyRequestParams(args: {
  system: string
  messages: Anthropic.MessageParam[]
}) {
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS.classify,
    system: args.system,
    messages: args.messages,
    output_config: {
      effort: EFFORT.classify,
      format: { type: 'json_schema' as const, schema: classifyJsonSchema },
    },
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/__tests__/anthropic.test.ts`
Expected: PASS — the six existing brief tests plus the seven new ones.

- [ ] **Step 5: Commit**

```bash
git add lib/anthropic.ts lib/__tests__/anthropic.test.ts
git commit -m "feat: add chat and classify request params"
```

---

### Task 5: Chat API route

**Files:**
- Create: `app/api/chat/route.ts`

**Interfaces:**
- Consumes: Tasks 1–4, plus `getJtbdList`, `getPlaybooksForJtbd`, `createServerClient`
- Produces: `POST /api/chat` accepting `{ chatId?: string; question: string }`, streaming `text/plain` and returning trailing metadata

- [ ] **Step 1: Write the route**

Create `app/api/chat/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { getAnthropicClient, chatRequestParams, classifyRequestParams } from '@/lib/anthropic'
import { buildClassifyRequest, classifySchema, resolveClassification } from '@/lib/prompts/classify'
import { buildChatRequest, type ChatTurn } from '@/lib/prompts/chat'
import { getPlaybooksForJtbd } from '@/lib/retrieval/jtbd'
import type { Jtbd, Org, PlaybookWithRelations } from '@/lib/types'

export const maxDuration = 300

export async function POST(request: Request) {
  let body: { chatId?: string; question?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Malformed request body.' }, { status: 400 })
  }

  const question = (body.question ?? '').trim()
  if (!question) {
    return NextResponse.json({ error: 'Ask a question first.' }, { status: 400 })
  }

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const { data: profile } = await supabase
    .from('profiles').select('org_id').eq('id', user.id).single()
  if (!profile) return NextResponse.json({ error: 'No profile' }, { status: 401 })

  const { data: org } = await supabase
    .from('orgs').select('*').eq('id', profile.org_id).single<Org>()
  if (!org) return NextResponse.json({ error: 'No workspace' }, { status: 404 })

  // ---- resolve or create the chat, scoped to this org ----
  let chatId = body.chatId ?? null
  if (chatId) {
    const { data: existing } = await supabase
      .from('chats').select('id').eq('id', chatId).eq('org_id', org.id).maybeSingle()
    if (!existing) chatId = null
  }
  if (!chatId) {
    const { data: created, error } = await supabase
      .from('chats')
      .insert({ org_id: org.id, title: question.slice(0, 80) })
      .select('id')
      .single()
    if (error || !created) {
      return NextResponse.json({ error: 'Could not start a chat.' }, { status: 500 })
    }
    chatId = created.id as string
  }

  // Narrow once, here. `chatId` is `string | null` above, and TypeScript will not
  // carry the narrowing into the ReadableStream closure below — use this const
  // everywhere from now on.
  const resolvedChatId: string = chatId

  const { data: priorRows } = await supabase
    .from('messages')
    .select('role, content')
    .eq('chat_id', resolvedChatId)
    .order('created_at', { ascending: true })
    .limit(20)
  const history: ChatTurn[] = (priorRows ?? []).map((m) => ({
    role: m.role as 'user' | 'assistant',
    content: m.content as string,
  }))

  await supabase.from('messages').insert({ chat_id: resolvedChatId, role: 'user', content: question })

  // ---- classify, then retrieve ----
  const { data: jtbdRows } = await supabase.from('jtbd').select('*').order('sort_order')
  const jtbds = ((jtbdRows ?? []) as Jtbd[]).filter((j) => j.slug !== 'uncategorized')

  const anthropic = getAnthropicClient()
  let matched: Jtbd[] = []
  try {
    const cReq = buildClassifyRequest(jtbds, question)
    const cMsg = await anthropic.messages.stream(classifyRequestParams(cReq)).finalMessage()
    const cText = cMsg.content.find((b) => b.type === 'text')
    if (cText && cText.type === 'text') {
      const parsed = classifySchema.safeParse(JSON.parse(cText.text))
      if (parsed.success) matched = resolveClassification(parsed.data, jtbds)
    }
  } catch {
    // Classification is best-effort. An empty match produces an honest
    // "no hive coverage" answer rather than failing the whole request.
    matched = []
  }

  const sections: { jtbd: Jtbd; playbooks: PlaybookWithRelations[] }[] = []
  for (const j of matched) {
    sections.push({ jtbd: j, playbooks: await getPlaybooksForJtbd(supabase, j.id) })
  }
  const injectedIds = sections.flatMap((s) => s.playbooks.map((p) => p.id))

  const { data: docs } = await supabase
    .from('org_context_docs').select('extracted_text').eq('org_id', org.id)

  const chatReq = buildChatRequest({
    sections,
    org,
    contextDocs: (docs ?? []).map((d) => d.extracted_text as string),
    history,
    question,
  })

  // ---- stream ----
  const encoder = new TextEncoder()
  let full = ''

  const stream = new ReadableStream({
    async start(controller) {
      try {
        const s = anthropic.messages.stream(chatRequestParams(chatReq))
        for await (const event of s) {
          if (
            event.type === 'content_block_delta' &&
            event.delta.type === 'text_delta'
          ) {
            full += event.delta.text
            controller.enqueue(encoder.encode(event.delta.text))
          }
        }
        const final = await s.finalMessage()
        if (final.stop_reason === 'refusal') {
          controller.enqueue(encoder.encode('\n\n[The model declined this request.]'))
        }
      } catch {
        controller.enqueue(
          encoder.encode('\n\n[The answer was interrupted. Please try again.]'),
        )
      } finally {
        if (full.trim()) {
          await supabase.from('messages').insert({
            chat_id: resolvedChatId,
            role: 'assistant',
            content: full,
            citations: injectedIds,
          })
        }
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Chat-Id': resolvedChatId,
      'X-Injected-Playbooks': injectedIds.join(','),
      'X-Matched-Jtbd': matched.map((j) => j.slug).join(','),
    },
  })
}
```

- [ ] **Step 2: Verify it type-checks and builds**

Run: `npx tsc --noEmit && npm run build`
Expected: both clean; `/api/chat` appears in the route list as `ƒ`.

- [ ] **Step 3: Verify the failure paths return JSON**

Start a dev server on an explicit port, then:

```bash
curl -s -o /dev/null -w "%{http_code}\n" -X POST http://localhost:3456/api/chat \
  -H 'Content-Type: application/json' -d '{"question":"hi"}'
```

Expected: `401` (not signed in), and the body is JSON with an `error` key — not HTML.

```bash
curl -s -X POST http://localhost:3456/api/chat \
  -H 'Content-Type: application/json' -d 'not json'
```

Expected: JSON `{"error":"Malformed request body."}`, status 400.

- [ ] **Step 4: Commit**

```bash
git add app/api/chat/route.ts
git commit -m "feat: add streaming chat route with classification and citations"
```

---

### Task 6: Chat UI

**Files:**
- Create: `components/CitedText.tsx`, `components/ChatPane.tsx`

**Interfaces:**
- Consumes: `parseCitations` from `lib/citations.ts`
- Produces: `<CitedText text validIds />`, `<ChatPane />`

- [ ] **Step 1: Write the citation renderer**

Create `components/CitedText.tsx`:

```tsx
'use client'

import { parseCitations } from '@/lib/citations'

export function CitedText({ text, validIds }: { text: string; validIds: string[] }) {
  const { segments } = parseCitations(text, validIds)
  return (
    <>
      {segments.map((s, i) =>
        s.kind === 'text' ? (
          <span key={i} className="whitespace-pre-wrap">{s.text}</span>
        ) : (
          <a
            key={i}
            href={`#playbook-${s.playbookId}`}
            title="Jump to the playbook this came from"
            className="mx-0.5 rounded px-1 font-[family-name:var(--font-space-mono)] text-xs underline"
            style={{ background: 'var(--surface-muted)' }}
          >
            source
          </a>
        ),
      )}
    </>
  )
}
```

- [ ] **Step 2: Write the chat pane**

Create `components/ChatPane.tsx`:

```tsx
'use client'

import { useRef, useState } from 'react'
import { CitedText } from './CitedText'

type Turn = { role: 'user' | 'assistant'; content: string; validIds: string[] }

export function ChatPane() {
  const [turns, setTurns] = useState<Turn[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const chatId = useRef<string | null>(null)

  async function send(e: React.FormEvent) {
    e.preventDefault()
    const question = input.trim()
    if (!question || busy) return

    setInput('')
    setError(null)
    setBusy(true)
    setTurns((t) => [
      ...t,
      { role: 'user', content: question, validIds: [] },
      { role: 'assistant', content: '', validIds: [] },
    ])

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: chatId.current, question }),
      })

      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({ error: 'Something went wrong.' }))
        throw new Error(j.error ?? 'Something went wrong.')
      }

      chatId.current = res.headers.get('X-Chat-Id') ?? chatId.current
      const validIds = (res.headers.get('X-Injected-Playbooks') ?? '')
        .split(',')
        .filter(Boolean)

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let acc = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        acc += decoder.decode(value, { stream: true })
        setTurns((t) => {
          const next = [...t]
          next[next.length - 1] = { role: 'assistant', content: acc, validIds }
          return next
        })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
      setTurns((t) => t.slice(0, -1))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex h-full flex-col rounded-lg border border-[var(--border)] bg-[var(--surface)]">
      <header className="border-b border-[var(--border)] p-4">
        <h2 className="font-semibold">Ask the hive</h2>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          Grounded in what people here have actually run. Answers cite their source.
        </p>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {turns.length === 0 && (
          <p className="text-sm text-[var(--ink-muted)]">
            Try: &ldquo;how do I build a target list for a dev tool?&rdquo;
          </p>
        )}
        {turns.map((t, i) => (
          <div
            key={i}
            className="rounded-lg p-3 text-sm"
            style={{
              background: t.role === 'user' ? 'var(--surface-muted)' : 'transparent',
            }}
          >
            <div className="mb-1 font-[family-name:var(--font-space-mono)] text-xs uppercase text-[var(--ink-muted)]">
              {t.role === 'user' ? 'You' : 'Hive'}
            </div>
            {t.role === 'assistant' ? (
              t.content ? (
                <CitedText text={t.content} validIds={t.validIds} />
              ) : (
                <span className="text-[var(--ink-muted)]">Reading the hive…</span>
              )
            ) : (
              <span className="whitespace-pre-wrap">{t.content}</span>
            )}
          </div>
        ))}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>

      <form onSubmit={send} className="border-t border-[var(--border)] p-3">
        <div className="flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about any GTM job…"
            className="flex-1 rounded border border-[var(--border)] p-2 text-sm"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="rounded px-4 text-sm font-medium text-white disabled:opacity-50"
            style={{ background: 'var(--navy)' }}
          >
            {busy ? '…' : 'Ask'}
          </button>
        </div>
      </form>
    </section>
  )
}
```

- [ ] **Step 3: Verify it builds**

Run: `npx tsc --noEmit && npm run build`
Expected: both clean.

- [ ] **Step 4: Commit**

```bash
git add components/CitedText.tsx components/ChatPane.tsx
git commit -m "feat: add streaming chat pane with citation rendering"
```

---

### Task 7: Suggested-action pre-filter

Deterministic narrowing before any LLM call. Plain code and SQL — no model involved.

**Files:**
- Create: `lib/retrieval/suggest.ts`
- Test: `lib/retrieval/__tests__/suggest.test.ts`

**Interfaces:**
- Consumes: `JtbdSummary` from `lib/retrieval/jtbd.ts`; `Org` from `lib/types.ts`
- Produces: `rankCandidates(jtbds: JtbdSummary[], org: Org): JtbdSummary[]`

- [ ] **Step 1: Write the failing test**

Create `lib/retrieval/__tests__/suggest.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { rankCandidates } from '@/lib/retrieval/suggest'
import type { JtbdSummary } from '@/lib/retrieval/jtbd'
import type { Org } from '@/lib/types'

function j(over: Partial<JtbdSummary>): JtbdSummary {
  return {
    id: 'x', slug: 'x', title: 'X', so_that: '', stage_group: 'Foundation',
    sort_order: 1, guide_md: null, playbook_count: 1, top_confidence: 'directional',
    ...over,
  }
}

const org: Org = {
  id: 'o', name: 'N', slug: 'n', description: null, problem_solved: null, icp: null,
  stage: 'pre_idea_concept', company_type: 'b2b_saas', target_motions: [],
  invite_code: 'A',
}

describe('rankCandidates', () => {
  it('drops categories with zero coverage — we cannot suggest what nobody has run', () => {
    const out = rankCandidates(
      [j({ slug: 'empty', playbook_count: 0 }), j({ slug: 'has', playbook_count: 2 })],
      org,
    )
    expect(out.map((c) => c.slug)).toEqual(['has'])
  })

  it('puts earlier stage groups first for an early-stage company', () => {
    const out = rankCandidates(
      [
        j({ slug: 'measure', stage_group: 'Measurement', sort_order: 15 }),
        j({ slug: 'foundation', stage_group: 'Foundation', sort_order: 1 }),
      ],
      org,
    )
    expect(out[0].slug).toBe('foundation')
  })

  it('breaks ties by stronger confidence', () => {
    const out = rankCandidates(
      [
        j({ slug: 'weak', sort_order: 5, top_confidence: 'unproven' }),
        j({ slug: 'strong', sort_order: 5, top_confidence: 'repeated_successfully' }),
      ],
      org,
    )
    expect(out[0].slug).toBe('strong')
  })

  it('returns at most 8 candidates so the ranking call stays cheap', () => {
    const many = Array.from({ length: 15 }, (_, i) =>
      j({ slug: `s${i}`, sort_order: i + 1 }),
    )
    expect(rankCandidates(many, org).length).toBeLessThanOrEqual(8)
  })

  it('is deterministic', () => {
    const input = [j({ slug: 'a', sort_order: 2 }), j({ slug: 'b', sort_order: 1 })]
    expect(rankCandidates(input, org).map((c) => c.slug)).toEqual(
      rankCandidates(input, org).map((c) => c.slug),
    )
  })

  it('does not mutate the caller array', () => {
    const input = [j({ slug: 'a', sort_order: 2 }), j({ slug: 'b', sort_order: 1 })]
    const before = input.map((c) => c.slug)
    rankCandidates(input, org)
    expect(input.map((c) => c.slug)).toEqual(before)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/retrieval/__tests__/suggest.test.ts`
Expected: FAIL — `Cannot find module '@/lib/retrieval/suggest'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/retrieval/suggest.ts`:

```ts
import { confidenceRank } from '@/lib/brand'
import type { JtbdSummary } from './jtbd'
import type { Org, Stage } from '@/lib/types'

/** How far along a company is, as an index into the stage progression. */
const STAGE_INDEX: Record<Stage, number> = {
  pre_idea_concept: 0,
  early_build_prelaunch: 1,
  launched_early_traction: 2,
  scaling: 3,
}

/** Roughly where each stage band belongs in a company's arc. */
const GROUP_INDEX: Record<string, number> = {
  Foundation: 0,
  Discovery: 1,
  Presence: 2,
  Demand: 3,
  Pipeline: 4,
  Partnerships: 5,
  Operations: 6,
  Measurement: 7,
}

const MAX_CANDIDATES = 8

/**
 * Deterministic pre-filter. Narrows the library to a short candidate list before
 * the ranking model sees it. No LLM here on purpose — coverage and stage fit are
 * facts, not judgment calls.
 */
export function rankCandidates(jtbds: JtbdSummary[], org: Org): JtbdSummary[] {
  const stage = org.stage ? STAGE_INDEX[org.stage] : 0

  return [...jtbds]
    .filter((j) => j.playbook_count > 0)
    .sort((a, b) => {
      // Distance from where this company is in its arc.
      const da = Math.abs((GROUP_INDEX[a.stage_group] ?? 0) - stage * 2)
      const db = Math.abs((GROUP_INDEX[b.stage_group] ?? 0) - stage * 2)
      if (da !== db) return da - db

      const ca = confidenceRank(a.top_confidence)
      const cb = confidenceRank(b.top_confidence)
      if (ca !== cb) return cb - ca

      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order
      return a.slug.localeCompare(b.slug)
    })
    .slice(0, MAX_CANDIDATES)
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/retrieval/__tests__/suggest.test.ts`
Expected: PASS — 6 tests passed.

- [ ] **Step 5: Commit**

```bash
git add lib/retrieval/suggest.ts lib/retrieval/__tests__/suggest.test.ts
git commit -m "feat: add deterministic suggested-action pre-filter"
```

---

### Task 8: Suggestion prompt, schema, and route

**Files:**
- Create: `lib/prompts/suggestions.ts`, `app/api/suggestions/route.ts`
- Test: `lib/prompts/__tests__/suggestions.test.ts`
- Modify: `lib/anthropic.ts` (add `suggestionsRequestParams`)

**Interfaces:**
- Consumes: Task 7 `rankCandidates`; `profileHash` from `lib/prompts/brief.ts`
- Produces:
  - `SUGGESTIONS_SYSTEM`, `suggestionsSchema`, `suggestionsJsonSchema`, `type Suggestions`
  - `buildSuggestionsRequest(candidates, org)`
  - `suggestionsRequestParams(args)`
  - `GET /api/suggestions` → `{ suggestions, cached }`

- [ ] **Step 1: Write the failing test**

Create `lib/prompts/__tests__/suggestions.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  buildSuggestionsRequest,
  suggestionsJsonSchema,
  suggestionsSchema,
} from '@/lib/prompts/suggestions'
import type { JtbdSummary } from '@/lib/retrieval/jtbd'
import type { Org } from '@/lib/types'

const CANDIDATES: JtbdSummary[] = [
  {
    id: 'id-1', slug: 'icp-definition', title: 'ICP definition and segmentation',
    so_that: 'Decide who to go after first', stage_group: 'Foundation',
    sort_order: 2, guide_md: null, playbook_count: 2, top_confidence: 'directional',
  },
]

const org: Org = {
  id: 'o1', name: 'Majordomo', slug: 'majordomo',
  description: 'LLM observability.', problem_solved: null, icp: null,
  stage: 'pre_idea_concept', company_type: 'dev_tool_infra',
  target_motions: ['plg-self-serve'], invite_code: 'ABC',
}

describe('suggestionsSchema', () => {
  const valid = {
    suggestions: [{ jtbd_slug: 'icp-definition', reason: 'You have no ICP written down yet.' }],
  }

  it('accepts a well-formed set', () => {
    expect(suggestionsSchema.parse(valid).suggestions).toHaveLength(1)
  })

  it('requires a reason on every suggestion', () => {
    expect(() =>
      suggestionsSchema.parse({ suggestions: [{ jtbd_slug: 'x' }] }),
    ).toThrow()
  })

  it('caps the set at five', () => {
    const six = {
      suggestions: Array.from({ length: 6 }, (_, i) => ({
        jtbd_slug: `s${i}`, reason: 'r',
      })),
    }
    expect(() => suggestionsSchema.parse(six)).toThrow()
  })
})

describe('suggestionsJsonSchema', () => {
  it('sets additionalProperties false on every object', () => {
    expect(suggestionsJsonSchema.additionalProperties).toBe(false)
    const item = suggestionsJsonSchema.properties.suggestions.items as Record<string, unknown>
    expect(item.additionalProperties).toBe(false)
  })
})

describe('buildSuggestionsRequest', () => {
  const req = buildSuggestionsRequest(CANDIDATES, org)
  const blocks = req.messages[0].content as { text: string; cache_control?: unknown }[]

  it('only offers slugs from the candidate list', () => {
    expect(blocks.map((b) => b.text).join('\n')).toContain('icp-definition')
  })

  it('includes the company profile so the reason can be specific', () => {
    expect(blocks.map((b) => b.text).join('\n')).toContain('Majordomo')
  })

  it('marks no block for caching — the candidate list is per-org', () => {
    for (const b of blocks) expect(b.cache_control).toBeUndefined()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/prompts/__tests__/suggestions.test.ts`
Expected: FAIL — `Cannot find module '@/lib/prompts/suggestions'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/prompts/suggestions.ts`:

```ts
import { z } from 'zod'
import type { JtbdSummary } from '@/lib/retrieval/jtbd'
import type { Org } from '@/lib/types'

export const SUGGESTIONS_SYSTEM = `You pick the next go-to-market jobs an early-stage
founder should tackle, from a shortlist that has already been filtered for coverage
and stage fit.

Rules:
1. Choose at most five, ordered most urgent first.
2. Give each a one-sentence reason grounded in THIS company's profile — their stage,
   what they build, who they sell to. A reason that would apply to any company is a
   bad reason.
3. Only use slugs from the supplied shortlist. Never invent one.
4. Prefer the thing that unblocks the most downstream work. A founder with no ICP
   should not be told to optimize outbound copy.`

export const suggestionsSchema = z.object({
  suggestions: z
    .array(z.object({ jtbd_slug: z.string().min(1), reason: z.string().min(1) }))
    .max(5),
})

export type Suggestions = z.infer<typeof suggestionsSchema>

export const suggestionsJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['suggestions'],
  properties: {
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['jtbd_slug', 'reason'],
        properties: { jtbd_slug: { type: 'string' }, reason: { type: 'string' } },
      },
    },
  },
} as const

export function buildSuggestionsRequest(candidates: JtbdSummary[], org: Org) {
  const shortlist = candidates
    .map(
      (c) =>
        `- ${c.slug} — ${c.title}. ${c.so_that} (${c.playbook_count} playbook${
          c.playbook_count === 1 ? '' : 's'
        }, strongest evidence: ${c.top_confidence ?? 'unstated'})`,
    )
    .join('\n')

  const profile = [
    `Name: ${org.name}`,
    org.description ? `What they do: ${org.description}` : '',
    org.problem_solved ? `Problem they solve: ${org.problem_solved}` : '',
    org.icp ? `ICP: ${org.icp}` : '',
    org.stage ? `Stage: ${org.stage}` : '',
    org.company_type ? `Company type: ${org.company_type}` : '',
    org.target_motions.length ? `Motions in mind: ${org.target_motions.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  return {
    system: SUGGESTIONS_SYSTEM,
    messages: [
      {
        role: 'user' as const,
        content: [
          { type: 'text' as const, text: `# Shortlist\n${shortlist}` },
          { type: 'text' as const, text: `# The company\n${profile}` },
          {
            type: 'text' as const,
            text: 'Pick the next jobs for this company. Return only the structured object.',
          },
        ],
      },
    ],
  }
}
```

Append to `lib/anthropic.ts`:

```ts
import { suggestionsJsonSchema } from './prompts/suggestions'

export function suggestionsRequestParams(args: {
  system: string
  messages: Anthropic.MessageParam[]
}) {
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS.suggestions,
    system: args.system,
    messages: args.messages,
    output_config: {
      effort: EFFORT.suggestions,
      format: { type: 'json_schema' as const, schema: suggestionsJsonSchema },
    },
  }
}
```

Create `app/api/suggestions/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { getAnthropicClient, suggestionsRequestParams } from '@/lib/anthropic'
import { buildSuggestionsRequest, suggestionsSchema } from '@/lib/prompts/suggestions'
import { profileHash } from '@/lib/prompts/brief'
import { getJtbdList } from '@/lib/retrieval/jtbd'
import { rankCandidates } from '@/lib/retrieval/suggest'
import type { Org } from '@/lib/types'

export const maxDuration = 300

export async function GET(request: Request) {
  const force = new URL(request.url).searchParams.get('regenerate') === '1'

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const { data: profile } = await supabase
    .from('profiles').select('org_id').eq('id', user.id).single()
  if (!profile) return NextResponse.json({ error: 'No profile' }, { status: 401 })

  const { data: org } = await supabase
    .from('orgs').select('*').eq('id', profile.org_id).single<Org>()
  if (!org) return NextResponse.json({ error: 'No workspace' }, { status: 404 })

  const { data: docs } = await supabase
    .from('org_context_docs').select('extracted_text').eq('org_id', org.id)
  const pHash = profileHash(org, (docs ?? []).map((d) => d.extracted_text as string))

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

  const jtbds = await getJtbdList(supabase)
  const candidates = rankCandidates(jtbds, org)
  if (candidates.length === 0) {
    return NextResponse.json({ suggestions: { suggestions: [] }, cached: false })
  }

  let parsedJson: unknown
  try {
    const req = buildSuggestionsRequest(candidates, org)
    const msg = await getAnthropicClient()
      .messages.stream(suggestionsRequestParams(req))
      .finalMessage()

    if (msg.stop_reason === 'refusal') {
      return NextResponse.json({ error: 'The model declined this request.' }, { status: 422 })
    }
    if (msg.stop_reason === 'max_tokens') {
      return NextResponse.json({ error: 'Suggestions were truncated. Try again.' }, { status: 502 })
    }
    const block = msg.content.find((b) => b.type === 'text')
    if (!block || block.type !== 'text') {
      return NextResponse.json({ error: 'No suggestions returned.' }, { status: 502 })
    }
    parsedJson = JSON.parse(block.text)
  } catch {
    return NextResponse.json({ error: 'Could not generate suggestions.' }, { status: 502 })
  }

  const parsed = suggestionsSchema.safeParse(parsedJson)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Suggestions failed validation.' }, { status: 502 })
  }

  // Drop anything the model invented that is not on the shortlist.
  const allowed = new Set(candidates.map((c) => c.slug))
  const clean = {
    suggestions: parsed.data.suggestions.filter((s) => allowed.has(s.jtbd_slug)),
  }

  await supabase.from('suggestions').upsert(
    { org_id: org.id, content: clean, profile_hash: pHash, created_at: new Date().toISOString() },
    { onConflict: 'org_id' },
  )

  return NextResponse.json({ suggestions: clean, cached: false })
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/prompts/__tests__/suggestions.test.ts && npx tsc --noEmit && npm run build`
Expected: 8 tests pass; tsc and build clean; `/api/suggestions` in the route list.

- [ ] **Step 5: Commit**

```bash
git add lib/prompts/suggestions.ts lib/prompts/__tests__/suggestions.test.ts lib/anthropic.ts app/api/suggestions/route.ts
git commit -m "feat: add ranked suggested actions with profile-keyed caching"
```

---

### Task 9: Hive directory

Derived entirely from existing playbook data — contributor × job, ranked by evidence strength.

**Files:**
- Create: `lib/retrieval/hive.ts`, `app/hive/page.tsx`
- Test: `lib/retrieval/__tests__/hive.test.ts`

**Interfaces:**
- Consumes: `confidenceRank` from `lib/brand.ts`
- Produces:
  - `type HiveEntry = { contributor: Contributor; jtbdTitle: string; jtbdSlug: string; playbookCount: number; topConfidence: Confidence | null }`
  - `buildHiveEntries(rows): HiveEntry[]`
  - `getHiveDirectory(db): Promise<HiveEntry[]>`

- [ ] **Step 1: Write the failing test**

Create `lib/retrieval/__tests__/hive.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { buildHiveEntries, type HiveRow } from '@/lib/retrieval/hive'

const C1 = { id: 'c1', name: 'Thomas Zang', normalized_name: 'thomas zang', email: null, bio: null }
const C2 = { id: 'c2', name: 'Grace McCamy', normalized_name: 'grace mccamy', email: null, bio: null }

function row(over: Partial<HiveRow> = {}): HiveRow {
  return {
    contributor: C1,
    jtbd_title: 'Outbound: list building',
    jtbd_slug: 'outbound-list-building',
    confidence: 'directional',
    ...over,
  }
}

describe('buildHiveEntries', () => {
  it('groups a contributor with a job and counts their playbooks', () => {
    const out = buildHiveEntries([row(), row()])
    expect(out).toHaveLength(1)
    expect(out[0].playbookCount).toBe(2)
    expect(out[0].contributor.name).toBe('Thomas Zang')
  })

  it('keeps the same contributor separate per job', () => {
    const out = buildHiveEntries([
      row(),
      row({ jtbd_slug: 'measurement', jtbd_title: 'Measurement' }),
    ])
    expect(out).toHaveLength(2)
  })

  it('reports the strongest confidence in the group', () => {
    const out = buildHiveEntries([
      row({ confidence: 'unproven' }),
      row({ confidence: 'repeated_successfully' }),
    ])
    expect(out[0].topConfidence).toBe('repeated_successfully')
  })

  it('orders strongest evidence first, then by count', () => {
    const out = buildHiveEntries([
      row({ contributor: C2, jtbd_slug: 'a', jtbd_title: 'A', confidence: 'unproven' }),
      row({ contributor: C1, jtbd_slug: 'b', jtbd_title: 'B', confidence: 'repeated_successfully' }),
    ])
    expect(out[0].contributor.name).toBe('Thomas Zang')
  })

  it('skips rows with no contributor rather than inventing one', () => {
    const out = buildHiveEntries([row({ contributor: null })])
    expect(out).toEqual([])
  })

  it('tolerates a null confidence', () => {
    const out = buildHiveEntries([row({ confidence: null })])
    expect(out[0].topConfidence).toBeNull()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/retrieval/__tests__/hive.test.ts`
Expected: FAIL — `Cannot find module '@/lib/retrieval/hive'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/retrieval/hive.ts`:

```ts
import type { SupabaseClient } from '@supabase/supabase-js'
import { confidenceRank } from '@/lib/brand'
import type { Confidence, Contributor } from '@/lib/types'

export interface HiveRow {
  contributor: Contributor | null
  jtbd_title: string
  jtbd_slug: string
  confidence: Confidence | null
}

export interface HiveEntry {
  contributor: Contributor
  jtbdTitle: string
  jtbdSlug: string
  playbookCount: number
  topConfidence: Confidence | null
}

export function buildHiveEntries(rows: HiveRow[]): HiveEntry[] {
  const byKey = new Map<string, HiveEntry>()

  for (const r of rows) {
    if (!r.contributor) continue
    const key = `${r.contributor.id}|${r.jtbd_slug}`
    const existing = byKey.get(key)
    if (existing) {
      existing.playbookCount += 1
      if (confidenceRank(r.confidence) > confidenceRank(existing.topConfidence)) {
        existing.topConfidence = r.confidence
      }
    } else {
      byKey.set(key, {
        contributor: r.contributor,
        jtbdTitle: r.jtbd_title,
        jtbdSlug: r.jtbd_slug,
        playbookCount: 1,
        topConfidence: r.confidence,
      })
    }
  }

  return [...byKey.values()].sort((a, b) => {
    const c = confidenceRank(b.topConfidence) - confidenceRank(a.topConfidence)
    if (c !== 0) return c
    if (b.playbookCount !== a.playbookCount) return b.playbookCount - a.playbookCount
    return a.contributor.name.localeCompare(b.contributor.name)
  })
}

/** Published playbooks only — a quarantined row must not put someone's name on the board. */
export async function getHiveDirectory(db: SupabaseClient): Promise<HiveEntry[]> {
  const { data, error } = await db
    .from('playbooks')
    .select('confidence, contributors ( id, name, normalized_name, email, bio ), jtbd ( title, slug )')
    .eq('status', 'published')
  if (error) throw new Error(`getHiveDirectory: ${error.message}`)

  const rows: HiveRow[] = (data ?? []).map((r) => {
    const rec = r as Record<string, unknown>
    const j = rec.jtbd as { title: string; slug: string } | null
    return {
      contributor: (rec.contributors as Contributor | null) ?? null,
      jtbd_title: j?.title ?? 'Unknown',
      jtbd_slug: j?.slug ?? 'unknown',
      confidence: (rec.confidence as Confidence | null) ?? null,
    }
  })

  return buildHiveEntries(rows)
}
```

Create `app/hive/page.tsx`:

```tsx
import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { getHiveDirectory } from '@/lib/retrieval/hive'
import { ConfidenceBadge } from '@/components/ConfidenceBadge'

export default async function HivePage() {
  const supabase = await createServerClient()
  const entries = await getHiveDirectory(supabase)

  const byPerson = new Map<string, typeof entries>()
  for (const e of entries) {
    byPerson.set(e.contributor.name, [...(byPerson.get(e.contributor.name) ?? []), e])
  }

  return (
    <main className="mx-auto max-w-4xl p-8">
      <Link href="/dashboard" className="font-[family-name:var(--font-space-mono)] text-xs underline">
        ← Library
      </Link>

      <header className="mt-4 mb-8">
        <h1 className="text-5xl font-semibold">Who to talk to</h1>
        <p className="mt-3 text-[var(--ink-muted)]">
          People in the hive who have actually run these jobs. Ask them.
        </p>
      </header>

      {byPerson.size === 0 ? (
        <p className="text-[var(--ink-muted)]">No contributors yet.</p>
      ) : (
        <div className="flex flex-col gap-6">
          {[...byPerson].map(([name, items]) => (
            <section
              key={name}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5"
            >
              <h2 className="text-xl font-semibold">{name}</h2>
              <ul className="mt-3 flex flex-col gap-2">
                {items.map((e) => (
                  <li key={e.jtbdSlug} className="flex flex-wrap items-center gap-2 text-sm">
                    <Link href={`/library/${e.jtbdSlug}`} className="underline">
                      {e.jtbdTitle}
                    </Link>
                    <span className="font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
                      {e.playbookCount} playbook{e.playbookCount === 1 ? '' : 's'}
                    </span>
                    <ConfidenceBadge level={e.topConfidence} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </main>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/retrieval/__tests__/hive.test.ts && npx tsc --noEmit && npm run build`
Expected: 6 tests pass; tsc and build clean; `/hive` in the route list.

- [ ] **Step 5: Commit**

```bash
git add lib/retrieval/hive.ts lib/retrieval/__tests__/hive.test.ts app/hive/page.tsx
git commit -m "feat: add hive directory derived from playbook contributors"
```

---

### Task 10: Wire the split-pane dashboard

Brings chat, suggestions, and the hive link onto the dashboard in the two-thirds / one-third layout from the design session.

**Files:**
- Create: `components/SuggestionCards.tsx`
- Modify: `app/dashboard/page.tsx`

**Interfaces:**
- Consumes: `ChatPane` (Task 6), `/api/suggestions` (Task 8), `getJtbdList`
- Produces: the finished dashboard

- [ ] **Step 1: Write the suggestion cards**

Create `components/SuggestionCards.tsx`:

```tsx
'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'

type Suggestion = { jtbd_slug: string; reason: string }

export function SuggestionCards({ titleBySlug }: { titleBySlug: Record<string, string> }) {
  const [items, setItems] = useState<Suggestion[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    ;(async () => {
      try {
        const res = await fetch('/api/suggestions')
        const json = await res.json()
        if (!res.ok) throw new Error(json.error ?? 'Could not load suggestions.')
        setItems(json.suggestions?.suggestions ?? [])
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not load suggestions.')
      }
    })()
  }, [])

  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (items === null) {
    return <p className="text-sm text-[var(--ink-muted)]">Working out where to start…</p>
  }
  if (items.length === 0) return null

  return (
    <section className="mb-8">
      <h2 className="mb-3 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
        Start here
      </h2>
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {items.map((s) => (
          <Link
            key={s.jtbd_slug}
            href={`/library/${s.jtbd_slug}`}
            className="rounded-lg border-2 p-4 transition hover:shadow-md"
            style={{ borderColor: 'var(--navy)', background: 'var(--surface)' }}
          >
            <div className="font-semibold">{titleBySlug[s.jtbd_slug] ?? s.jtbd_slug}</div>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">{s.reason}</p>
          </Link>
        ))}
      </div>
    </section>
  )
}
```

- [ ] **Step 2: Rewrite the dashboard as a split pane**

Replace `app/dashboard/page.tsx`:

```tsx
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { getJtbdList } from '@/lib/retrieval/jtbd'
import { JtbdCard } from '@/components/JtbdCard'
import { ChatPane } from '@/components/ChatPane'
import { SuggestionCards } from '@/components/SuggestionCards'

export default async function DashboardPage() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data: profile } = await supabase
    .from('profiles').select('org_id').eq('id', user.id).maybeSingle()
  if (!profile) redirect('/sign-in')

  const jtbds = await getJtbdList(supabase)

  const groups = new Map<string, typeof jtbds>()
  for (const j of jtbds) {
    groups.set(j.stage_group, [...(groups.get(j.stage_group) ?? []), j])
  }

  const titleBySlug: Record<string, string> = {}
  for (const j of jtbds) titleBySlug[j.slug] = j.title

  return (
    <main className="mx-auto max-w-[1600px] p-6">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-5xl font-semibold">Your GTM library</h1>
          <p className="mt-2 text-[var(--ink-muted)]">
            Fifteen jobs, backed by what the hive has actually run.
          </p>
        </div>
        <Link href="/hive" className="text-sm underline">
          Who to talk to →
        </Link>
      </header>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* two-thirds: suggestions + library */}
        <div className="lg:col-span-2">
          <SuggestionCards titleBySlug={titleBySlug} />

          {[...groups].map(([group, items]) => (
            <section key={group} className="mb-8">
              <h2 className="mb-3 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
                {group}
              </h2>
              <div className="grid gap-4 md:grid-cols-2">
                {items.map((j) => (
                  <JtbdCard key={j.id} jtbd={j} />
                ))}
              </div>
            </section>
          ))}
        </div>

        {/* one-third: chat */}
        <div className="lg:sticky lg:top-6 lg:h-[calc(100vh-3rem)]">
          <ChatPane />
        </div>
      </div>
    </main>
  )
}
```

- [ ] **Step 3: Verify against the real database**

Run `npx tsc --noEmit && npm run build`, then start a dev server on an explicit port. Create a test user, org, and profile through the **service-role admin API** (`admin.auth.admin.createUser({ email, password, email_confirm: true })` — do NOT use `auth.signUp`, the project's hourly email limit is easily exhausted), give the org a name, description, stage, and company type, then sign in with the anon client to get a session cookie and fetch `/dashboard`.

Confirm from the rendered HTML:
1. Status 200.
2. All 15 category titles present, grouped under their stage headings.
3. The chat pane renders with its placeholder prompt.
4. Suggestion cards appear, each naming a real category slug and carrying a company-specific reason.
5. `/hive` returns 200 and lists the 5 contributors.

Then POST a real question to `/api/chat` with that session:

```bash
curl -sS -N -X POST http://localhost:3456/api/chat \
  -H 'Content-Type: application/json' -b cookies.txt \
  -d '{"question":"how do I build a target account list for a dev tool?"}' -D headers.txt
```

Confirm: the body streams text; `X-Matched-Jtbd` names a sensible category; and **every `[[pb:<uuid>]]` marker in the body appears in `X-Injected-Playbooks`.** A marker that does not is a hallucinated citation and a serious finding — report it rather than working around it.

Delete the test user, org, profile, and any `chats`/`messages`/`suggestions` rows created. Confirm the 34 playbooks are still intact.

- [ ] **Step 4: Commit**

```bash
git add components/SuggestionCards.tsx app/dashboard/page.tsx
git commit -m "feat: wire split-pane dashboard with chat and suggested actions"
```

---

## Definition of Done

- [ ] `npm test` passes — 103 existing plus 55 new (11 + 10 + 7 + 7 + 6 + 8 + 6)
- [ ] `npx tsc --noEmit` and `npm run build` both clean
- [ ] A signed-in founder sees suggestions, the library, and a working chat pane on one screen
- [ ] Chat answers stream, cite real playbooks, and link to them
- [ ] Every citation marker rendered resolves to a playbook that was actually injected
- [ ] A question with no hive coverage produces an honest "nobody has run this" answer
- [ ] Suggestions are cached per org and regenerate when the profile changes
- [ ] `/hive` lists contributors by job, strongest evidence first
- [ ] No `needs_review` playbook appears in any prompt or any page
