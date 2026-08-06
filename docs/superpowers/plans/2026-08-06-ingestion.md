# Phase 5 — Ingestion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a founder hand the app a document — a transcript, a doc, a deck — and get back draft playbooks they only have to correct, plus a way to file company context that every prompt already reads but nothing has ever written.

**Architecture:** All logic lives in `lib/ingest/` as plain functions with no Next.js or React dependency, reached through API routes rather than server actions, so the Phase 7 MCP server can call the same contract without duplicating it. Extraction returns several candidates from one document; the ones you keep save as `needs_review` playbooks, which are already excluded from every prompt — so the `playbooks` table doubles as the drafts table and no new table is introduced.

**Tech Stack:** Next.js 16 (App Router) · React 19 · Tailwind 4 · Supabase · `@anthropic-ai/sdk` · Zod 4 · Vitest · new: `unpdf`

**Spec:** `docs/superpowers/specs/2026-08-06-ingestion-design.md`

## Global Constraints

- Model is `claude-sonnet-5`. Never pass `thinking`. Never pass `temperature` / `top_p` / `top_k` — Sonnet 5 rejects them with a 400. Always stream.
- Structured-output JSON Schemas require `additionalProperties: false` on **every** object and must contain **no** `minItems` and **no** `minLength`. Length constraints live in Zod only.
- Block order is `system → jtbd catalog (cached) → document`. The catalog carries the single `cache_control` breakpoint and nothing dynamic may precede it.
- `INGEST_SYSTEM` is a frozen, template-free string. No `${...}` interpolation — it is the cache prefix.
- Tests are Vitest, `environment: 'node'`, and `vitest.config.ts` includes **only** `**/__tests__/**/*.test.ts`. Do not add `.test.tsx` files — they will not run. Logic that needs testing goes in `lib/`; React components stay thin and are verified manually.
- Gap markers are the literal string `[NEED FROM YOU] <what is missing>`. `PLACEHOLDER = /\[NEED\b/i` in `lib/import/normalize.ts` already matches this — do not define a second pattern.
- Never apply a migration. Write the `.sql` file; Rayyan applies it by hand. Every migration is also appended to `supabase/schema.sql`.
- Never `git add -A` or `git add .`. The working tree carries unrelated untracked paths (`.claude/`, `supabase/migrations/gtm-in-a-box.code-workspace`).
- Run `npm test`, `npx tsc --noEmit`, and `npm run build` before every commit. The suite is at **326 passing** at the start of this plan.

## File Structure

**Create:**
- `lib/ingest/extract-text.ts` — pasted text passthrough and PDF text extraction
- `lib/ingest/__tests__/extract-text.test.ts`
- `lib/ingest/fixtures/two-line.pdf` — committed fixture
- `lib/ingest/schema.ts` — candidate Zod schema, hand-written JSON Schema, `Candidate` type
- `lib/ingest/__tests__/schema.test.ts`
- `lib/ingest/prompt.ts` — `INGEST_SYSTEM`, `buildIngestRequest`
- `lib/ingest/__tests__/prompt.test.ts`
- `lib/ingest/sanitize.ts` — `sanitizeCandidates`
- `lib/ingest/__tests__/sanitize.test.ts`
- `lib/ingest/to-row.ts` — `candidateToRow`
- `lib/ingest/__tests__/to-row.test.ts`
- `app/api/ingest/extract/route.ts`
- `app/api/ingest/save/route.ts`
- `app/api/ingest/context/route.ts`
- `components/IngestPanel.tsx` — paste/upload + destination choice
- `components/CandidateList.tsx` — selection cards
- `components/DraftList.tsx` — "Needs your review (N)"
- `app/(app)/contribute/draft/[id]/page.tsx` — finish one draft

**Modify:**
- `lib/prompts/model.ts` — add `ingest` to `CallPath`, `EFFORT`, `MAX_TOKENS`
- `lib/anthropic.ts` — `ingestRequestParams`
- `lib/contribute/playbook-form.ts` — `preparePlaybook` gains a `status` argument
- `components/PlaybookForm.tsx` — accepts optional `initial` values and an optional draft id
- `app/(app)/contribute/actions.ts` — `updateDraftPlaybook`
- `app/(app)/contribute/page.tsx` — mount `IngestPanel` and `DraftList`
- `package.json` — `unpdf`

**One migration, added after Task 6 — see Task 7.** This phase adds no columns and no tables; `org_context_docs` and `playbooks.status` already exist. But the RLS policies do not permit what this phase does with them, and that was not discovered until Task 6. The original claim of "no migration" in this plan was wrong.

---

## Task 1: Text extraction

**Files:**
- Create: `lib/ingest/extract-text.ts`, `lib/ingest/__tests__/extract-text.test.ts`, `lib/ingest/fixtures/two-line.pdf`
- Modify: `package.json`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `MAX_INPUT_CHARS: 120_000`, `type ExtractResult = { ok: true; text: string } | { ok: false; reason: 'empty' | 'no-text-layer' | 'too-long'; detail: string }`, `extractFromText(raw: string): ExtractResult`, and `extractFromPdf(bytes: Uint8Array): Promise<ExtractResult>` from `lib/ingest/extract-text.ts`.

The two failure modes that matter are a scanned PDF with no text layer and a document past the budget. Both return a typed reason rather than throwing, because both need a specific user-facing message and neither is exceptional.

- [ ] **Step 1: Install the PDF dependency**

```bash
npm install unpdf
```

`unpdf` wraps pdf.js with no native dependencies and is built for serverless runtimes, which matters because these routes run on Vercel. Do not install `pdf-parse` — it shells out to a native build and fails on Vercel's runtime.

- [ ] **Step 2: Write the failing test**

Create `lib/ingest/__tests__/extract-text.test.ts`:

```ts
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MAX_INPUT_CHARS, extractFromPdf, extractFromText } from '@/lib/ingest/extract-text'

describe('extractFromText', () => {
  it('passes pasted text through, trimmed', () => {
    expect(extractFromText('  a transcript  ')).toEqual({ ok: true, text: 'a transcript' })
  })

  it('rejects an empty paste', () => {
    expect(extractFromText('   ')).toEqual({
      ok: false,
      reason: 'empty',
      detail: 'There is nothing to read here.',
    })
  })

  // Truncating silently would produce a worse extraction the user cannot
  // diagnose — they would see a partial playbook and not know why.
  it('rejects a document past the budget and names the size', () => {
    const result = extractFromText('x'.repeat(MAX_INPUT_CHARS + 1))
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected failure')
    expect(result.reason).toBe('too-long')
    expect(result.detail).toContain('120,000')
  })

  it('accepts a document exactly at the budget', () => {
    expect(extractFromText('x'.repeat(MAX_INPUT_CHARS)).ok).toBe(true)
  })
})

describe('extractFromPdf', () => {
  const fixture = () =>
    new Uint8Array(readFileSync(join(process.cwd(), 'lib/ingest/fixtures/two-line.pdf')))

  it('pulls the text layer out of a real PDF', async () => {
    const result = await extractFromPdf(fixture())
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.detail)
    expect(result.text).toContain('Stack-first prospecting')
  })

  // A scanned deck is the most likely real failure, and "extraction failed"
  // would send the user looking for a bug instead of pasting the text.
  it('reports a missing text layer distinctly from a parse failure', async () => {
    const blank = await extractFromPdf(new Uint8Array([0x25, 0x50, 0x44, 0x46]))
    expect(blank.ok).toBe(false)
    if (blank.ok) throw new Error('expected failure')
    expect(blank.reason).toBe('no-text-layer')
  })
})
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run lib/ingest/__tests__/extract-text.test.ts`
Expected: FAIL — cannot resolve `@/lib/ingest/extract-text`.

- [ ] **Step 4: Create the fixture PDF**

Write a two-line PDF to `lib/ingest/fixtures/two-line.pdf` whose text layer contains the exact string `Stack-first prospecting`. Generate it with a scratch Node script — do **not** hand-write PDF bytes into the repo, and do not commit the generator.

The fixture must be a real PDF with a real text layer, because the point of this test is to exercise `unpdf` rather than a mock. Keep it under 10 KB. Verify after creating it that `extractFromPdf` finds the string, and say in your report how you generated it.

- [ ] **Step 5: Write the extractor**

Create `lib/ingest/extract-text.ts`:

```ts
import { extractText as unpdfExtractText, getDocumentProxy } from 'unpdf'

/**
 * A forty-minute transcript runs roughly 40,000–55,000 characters, so this
 * leaves headroom for a long strategy doc while keeping one upload's cost
 * bounded. Rejecting past it beats truncating: a silently clipped document
 * produces a worse extraction the reader cannot diagnose.
 */
export const MAX_INPUT_CHARS = 120_000

export type ExtractResult =
  | { ok: true; text: string }
  | { ok: false; reason: 'empty' | 'no-text-layer' | 'too-long'; detail: string }

function budget(text: string): ExtractResult {
  const trimmed = text.trim()
  if (!trimmed) return { ok: false, reason: 'empty', detail: 'There is nothing to read here.' }
  if (trimmed.length > MAX_INPUT_CHARS) {
    return {
      ok: false,
      reason: 'too-long',
      detail: `That is ${trimmed.length.toLocaleString('en-US')} characters. The limit is ${MAX_INPUT_CHARS.toLocaleString('en-US')} — try the most relevant section.`,
    }
  }
  return { ok: true, text: trimmed }
}

export function extractFromText(raw: string): ExtractResult {
  return budget(raw)
}

/**
 * PDF text layer only. A scanned or image-only PDF yields nothing, which is
 * reported as `no-text-layer` rather than as a parse failure — the user's fix
 * is to paste the text, and telling them the file is broken sends them
 * looking for a bug instead.
 */
export async function extractFromPdf(bytes: Uint8Array): Promise<ExtractResult> {
  let joined: string
  try {
    const pdf = await getDocumentProxy(bytes)
    const { text } = await unpdfExtractText(pdf, { mergePages: true })
    joined = Array.isArray(text) ? text.join('\n') : text
  } catch {
    return {
      ok: false,
      reason: 'no-text-layer',
      detail: 'Could not read this PDF. If it is a scan, paste the text instead.',
    }
  }

  if (!joined.trim()) {
    return {
      ok: false,
      reason: 'no-text-layer',
      detail: 'This PDF has no selectable text — it may be a scan. Paste the text instead.',
    }
  }
  return budget(joined)
}
```

**Verify `unpdf`'s API against the installed version before assuming this compiles.** `getDocumentProxy` and `extractText` are its documented exports and `extractText` returns `{ totalPages, text }` where `text` is a string when `mergePages` is true, but if the installed version differs, adapt the call and say so in your report rather than forcing this shape.

- [ ] **Step 6: Run test to verify it passes**

Run: `npx vitest run lib/ingest/__tests__/extract-text.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 7: Full suite, typecheck, build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: PASS. `unpdf` pulls in pdf.js, so the build is the step that catches a bundler incompatibility — do not skip it.

- [ ] **Step 8: Commit**

```bash
git add lib/ingest/extract-text.ts lib/ingest/__tests__/extract-text.test.ts \
  lib/ingest/fixtures/two-line.pdf package.json package-lock.json
git commit -m "feat: read text out of a paste or a PDF

The first half of ingestion, and the half with no model in it. Budget
failures and a missing text layer are typed results rather than thrown
errors, because both need a specific message: a scanned deck is the most
likely real failure and 'extraction failed' would send someone looking for
a bug when the fix is to paste the text."
```

---

## Task 2: Org context documents

**Files:**
- Create: `app/api/ingest/context/route.ts`
- Modify: none

**Interfaces:**
- Consumes: `extractFromText`, `extractFromPdf`, `ExtractResult` (Task 1).
- Produces: `POST /api/ingest/context` accepting multipart form data with `label`, and either `text` or `file`; returns `{ ok: true }` or `{ error }`.

This task lands before the extraction contract on purpose. It has no model call, it is small, and it closes a gap that has existed since `org_context_docs` was built: the table is read by `app/api/brief/[jtbdId]/route.ts`, `app/api/chat/route.ts`, and `app/api/suggestions/route.ts`, and nothing has ever written to it. After this task, uploading a positioning doc improves the next brief.

- [ ] **Step 1: Read the surrounding conventions**

Read `app/api/suggestions/route.ts` end to end before writing anything. It is the shortest route in the app and shows the house pattern: `createServerClient()`, `auth.getUser()`, the 401 shape, resolving `org_id` from `profiles`, and the error-response shape. Match it. Do not invent a different error contract.

- [ ] **Step 2: Write the route**

Create `app/api/ingest/context/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { extractFromPdf, extractFromText, type ExtractResult } from '@/lib/ingest/extract-text'

/**
 * Files company context that every prompt path already reads. There is no
 * model call here — the document's own words are the context, and
 * paraphrasing them through a model would only lose detail and add cost.
 */
export async function POST(request: Request) {
  const supabase = await createServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 })

  const { data: profile } = await supabase
    .from('profiles')
    .select('org_id')
    .eq('id', user.id)
    .maybeSingle()
  if (!profile) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 })

  const form = await request.formData()
  const label = (form.get('label') as string | null)?.trim() || null
  const file = form.get('file')
  const pasted = form.get('text')

  let result: ExtractResult
  if (file instanceof File && file.size > 0) {
    result = await extractFromPdf(new Uint8Array(await file.arrayBuffer()))
  } else if (typeof pasted === 'string') {
    result = extractFromText(pasted)
  } else {
    return NextResponse.json({ error: 'Nothing to read here.' }, { status: 400 })
  }

  if (!result.ok) return NextResponse.json({ error: result.detail }, { status: 400 })

  const { error } = await supabase.from('org_context_docs').insert({
    org_id: profile.org_id,
    // `kind` is constrained to ('upload','url'). A paste is neither, but it is
    // direct content rather than a fetched link, so it files as 'upload'
    // alongside a PDF. Verified before choosing this: all three readers
    // (brief, chat, suggestions) select only extracted_text, so nothing
    // distinguishes the two — widening the constraint would add a migration
    // for a value no code reads.
    kind: 'upload',
    label,
    source_url: null,
    // Deliberately null: the file is parsed in this request and discarded.
    // See the spec's "Extract and discard" decision.
    storage_path: null,
    extracted_text: result.text,
  })
  if (error) {
    console.error('ingest context: insert failed', error)
    return NextResponse.json({ error: 'Could not save that. Try again.' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
```

The `label` is worth getting right in the UI rather than here: an untitled context doc is indistinguishable from every other one in the table, and nothing else in the app names them.

- [ ] **Step 3: Typecheck and build**

Run: `npx tsc --noEmit && npm run build`
Expected: no errors, and `/api/ingest/context` appears in the route list.

- [ ] **Step 4: Run the full suite**

Run: `npm test`
Expected: PASS, unchanged count. This task adds no tests — the route is thin glue over Task 1's tested extractor, and route handlers are not unit-testable under this project's setup.

- [ ] **Step 5: Commit**

```bash
git add app/api/ingest/context/route.ts
git commit -m "feat: file company context documents

org_context_docs has been read by the brief, chat and suggestions paths
since it was built, and nothing has ever written a row to it — company
context could only reach a prompt via hand-written SQL. No model call: the
document's own words are the context, and paraphrasing them through a model
would lose detail and add cost."
```

---

## Task 3: The extraction contract

**Files:**
- Create: `lib/ingest/schema.ts`, `lib/ingest/__tests__/schema.test.ts`, `lib/ingest/prompt.ts`, `lib/ingest/__tests__/prompt.test.ts`
- Modify: `lib/prompts/model.ts`, `lib/anthropic.ts`

**Interfaces:**
- Consumes: nothing from Tasks 1 or 2.
- Produces: `candidateSchema`, `candidatesSchema`, `candidatesJsonSchema`, `type Candidate` from `lib/ingest/schema.ts`; `INGEST_SYSTEM`, `buildIngestRequest(jtbds, document)` from `lib/ingest/prompt.ts`; `ingestRequestParams` from `lib/anthropic.ts`.

- [ ] **Step 1: Write the failing schema test**

Create `lib/ingest/__tests__/schema.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { candidateSchema, candidatesJsonSchema } from '@/lib/ingest/schema'

const valid = {
  summary: 'Stack-first prospecting beat keyword search',
  jtbd_slug: 'find-your-first-customers',
  one_sentence: 'We used TheirStack to find accounts already running Segment.',
  what_we_tried: 'Pulled 200 accounts by installed tech, then wrote to the ops lead.',
  use_when: null,
  do_not_use_when: null,
  desired_outcome: null,
  progress_signals: null,
  inputs_required: null,
  outputs_produced: null,
  what_worked: 'Reply rate roughly tripled.',
  what_did_not_work: null,
  evidence: '[NEED FROM YOU] the actual reply rate numbers',
  confidence: '[NEED FROM YOU] whether you have repeated this',
  customization: null,
  open_questions: null,
  assets_raw: null,
  motions: ['outbound'],
}

describe('candidateSchema', () => {
  it('accepts a well-formed candidate', () => {
    expect(candidateSchema.parse(valid)).toEqual(valid)
  })

  it('requires one_sentence — a candidate without it is not a playbook', () => {
    expect(() => candidateSchema.parse({ ...valid, one_sentence: '' })).toThrow()
  })

  it('requires what_we_tried', () => {
    expect(() => candidateSchema.parse({ ...valid, what_we_tried: '' })).toThrow()
  })

  it('requires a jtbd_slug', () => {
    expect(() => candidateSchema.parse({ ...valid, jtbd_slug: '' })).toThrow()
  })

  it('requires a summary for the selection card', () => {
    expect(() => candidateSchema.parse({ ...valid, summary: '' })).toThrow()
  })

  // Confidence is raw text on purpose so it can carry a marker, which is what
  // makes normalizeConfidence quarantine the row. Typing it as the enum here
  // would make that impossible.
  it('carries confidence as free text, not the enum', () => {
    expect(() => candidateSchema.parse({ ...valid, confidence: 'not an enum value' })).not.toThrow()
  })

  it('allows every optional field to be null', () => {
    const bare = { ...valid, what_worked: null, evidence: null, confidence: null }
    expect(() => candidateSchema.parse(bare)).not.toThrow()
  })
})

describe('candidatesJsonSchema', () => {
  it('sets additionalProperties false on every nested object', () => {
    const seen: boolean[] = []
    const walk = (node: unknown): void => {
      if (typeof node !== 'object' || node === null) return
      const obj = node as Record<string, unknown>
      if (obj.type === 'object') seen.push(obj.additionalProperties === false)
      for (const value of Object.values(obj)) walk(value)
    }
    walk(candidatesJsonSchema)
    expect(seen.length).toBeGreaterThan(1)
    expect(seen.every(Boolean)).toBe(true)
  })

  it('carries no minItems or minLength anywhere — structured outputs reject them', () => {
    const json = JSON.stringify(candidatesJsonSchema)
    expect(json).not.toContain('minItems')
    expect(json).not.toContain('minLength')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/ingest/__tests__/schema.test.ts`
Expected: FAIL — cannot resolve `@/lib/ingest/schema`.

- [ ] **Step 3: Write the schema**

Create `lib/ingest/schema.ts`:

```ts
import { z } from 'zod'

/**
 * One candidate playbook extracted from a document.
 *
 * Every free-text field of `playbookFormSchema` appears here as a string,
 * with three differences:
 *  - `jtbd_slug` replaces the form's `jtbd_id`. The model has no way to know
 *    a database id; the slug is resolved against the real catalog on save.
 *  - `summary` is for the selection card only and is never persisted.
 *  - `confidence` is raw text rather than the enum, so it can hold a
 *    `[NEED FROM YOU]` marker. `normalizeConfidence` converts it on save and
 *    returns needsReview: true for a marker — which is what makes every
 *    extraction start quarantined.
 */
export const candidateSchema = z.object({
  summary: z.string().min(1),
  jtbd_slug: z.string().min(1),
  one_sentence: z.string().min(1),
  what_we_tried: z.string().min(1),
  use_when: z.string().nullable(),
  do_not_use_when: z.string().nullable(),
  desired_outcome: z.string().nullable(),
  progress_signals: z.string().nullable(),
  inputs_required: z.string().nullable(),
  outputs_produced: z.string().nullable(),
  what_worked: z.string().nullable(),
  what_did_not_work: z.string().nullable(),
  evidence: z.string().nullable(),
  confidence: z.string().nullable(),
  customization: z.string().nullable(),
  open_questions: z.string().nullable(),
  assets_raw: z.string().nullable(),
  motions: z.array(z.string()),
})

export type Candidate = z.infer<typeof candidateSchema>

export const candidatesSchema = z.object({ candidates: z.array(candidateSchema) })

const nullableString = { type: ['string', 'null'] } as const
const requiredString = { type: 'string' } as const

/**
 * Hand-written JSON Schema for `output_config.format`. Structured outputs
 * require `additionalProperties: false` on every object and reject length
 * constraints, so `min(1)` lives in Zod only.
 */
export const candidatesJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['candidates'],
  properties: {
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'summary',
          'jtbd_slug',
          'one_sentence',
          'what_we_tried',
          'use_when',
          'do_not_use_when',
          'desired_outcome',
          'progress_signals',
          'inputs_required',
          'outputs_produced',
          'what_worked',
          'what_did_not_work',
          'evidence',
          'confidence',
          'customization',
          'open_questions',
          'assets_raw',
          'motions',
        ],
        properties: {
          summary: requiredString,
          jtbd_slug: requiredString,
          one_sentence: requiredString,
          what_we_tried: requiredString,
          use_when: nullableString,
          do_not_use_when: nullableString,
          desired_outcome: nullableString,
          progress_signals: nullableString,
          inputs_required: nullableString,
          outputs_produced: nullableString,
          what_worked: nullableString,
          what_did_not_work: nullableString,
          evidence: nullableString,
          confidence: nullableString,
          customization: nullableString,
          open_questions: nullableString,
          assets_raw: nullableString,
          motions: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
} as const
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/ingest/__tests__/schema.test.ts`
Expected: PASS, 9 tests.

- [ ] **Step 5: Write the failing prompt test**

Create `lib/ingest/__tests__/prompt.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { INGEST_SYSTEM, buildIngestRequest } from '@/lib/ingest/prompt'
import type { Jtbd } from '@/lib/types'

const jtbds = [
  { slug: 'find-first-customers', title: 'Find your first customers', so_that: 'you have pipeline.' },
  { slug: 'price-it', title: 'Price it', so_that: 'you stop guessing.' },
] as unknown as Jtbd[]

describe('INGEST_SYSTEM', () => {
  it('interpolates nothing — it is the cache prefix', () => {
    expect(INGEST_SYSTEM).not.toContain('${')
  })

  it('names the marker format the importer already recognises', () => {
    expect(INGEST_SYSTEM).toContain('[NEED FROM YOU]')
  })

  it('tells the model confidence is always a marker', () => {
    expect(INGEST_SYSTEM.toLowerCase()).toContain('confidence')
  })

  it('forbids inventing a category slug', () => {
    expect(INGEST_SYSTEM.toLowerCase()).toContain('never invent')
  })
})

describe('buildIngestRequest', () => {
  // The catalog is identical for every user and every upload; the document is
  // the dynamic tail. Getting this backwards costs the cache hit on every call.
  it('caches the catalog block and nothing else, with the document after it', () => {
    const req = buildIngestRequest(jtbds, 'a transcript about outbound')
    const blocks = req.messages[0].content as { text: string; cache_control?: unknown }[]
    const cached = blocks.filter((b) => b.cache_control !== undefined)
    expect(cached).toHaveLength(1)
    expect(blocks.indexOf(cached[0])).toBe(0)
    expect(blocks[0].text).not.toContain('a transcript about outbound')
  })

  it('puts every catalog slug in the cached block', () => {
    const req = buildIngestRequest(jtbds, 'doc')
    const blocks = req.messages[0].content as { text: string }[]
    expect(blocks[0].text).toContain('find-first-customers')
    expect(blocks[0].text).toContain('price-it')
  })

  it('carries the document verbatim', () => {
    const req = buildIngestRequest(jtbds, 'Stack-first prospecting worked.')
    const joined = (req.messages[0].content as { text: string }[]).map((b) => b.text).join('\n')
    expect(joined).toContain('Stack-first prospecting worked.')
  })
})
```

- [ ] **Step 6: Run test to verify it fails**

Run: `npx vitest run lib/ingest/__tests__/prompt.test.ts`
Expected: FAIL — cannot resolve `@/lib/ingest/prompt`.

- [ ] **Step 7: Write the prompt**

Create `lib/ingest/prompt.ts`:

```ts
import { MOTIONS, type Jtbd } from '@/lib/types'

/** Frozen — nothing interpolated. This is a cache prefix. */
export const INGEST_SYSTEM = `You read a document a founder has given you and pull out the
go-to-market plays it describes, so they can contribute them to the hive without
retyping everything from memory.

A play is something they actually did, with an outcome. Not a plan, not an
intention, not an idea someone floated. If the document describes three separate
things they tried, return three candidates. If it describes none, return an empty
list — that is a normal answer, not a failure.

Rules:
1. Ground every field in the document. You are extracting, not advising. If the
   document does not say it, do not write it.
2. \`one_sentence\` and \`what_we_tried\` must come from the document. If you cannot
   fill both from what you were given, this is not a play — leave it out entirely
   rather than emitting a thin candidate.
3. Where the document gestures at something without stating it, write
   "[NEED FROM YOU] " followed by exactly what is missing. Where the document is
   simply silent on a field, use null. Do not mark every empty field — a founder
   facing twelve markers will abandon the draft.
4. \`confidence\` is ALWAYS "[NEED FROM YOU] " plus a short question about how many
   times they have run this. Whether a play was unproven, directional, validated
   once, or repeated successfully is a claim about their own results. Documents
   rarely state it and you must never guess it.
5. \`jtbd_slug\` must be a slug from the supplied catalog, verbatim. Pick by what
   the play is FOR, not by keyword overlap. Never invent a slug.
6. \`summary\` is one short line naming the play, shown in a list so they can
   decide whether to keep it. Make it specific: "Stack-first prospecting beat
   keyword search", not "Outbound experiment".
7. \`motions\` are go-to-market motion slugs the play belongs to. Use only slugs
   from the supplied catalog, and an empty array when none clearly apply.
8. Quote numbers exactly as the document gives them. Never round, never
   extrapolate, and never convert a vague claim into a figure.`

/**
 * Both catalogs live in the cached block. The job list changes only when a
 * category is added, and MOTIONS is a compile-time constant — so this prefix
 * is identical for every user and every upload, which is the whole point of
 * putting the breakpoint here.
 */
function serializeCatalog(jtbds: Jtbd[]): string {
  const categories = jtbds.map((j) => `- ${j.slug} — ${j.title}. ${j.so_that}`).join('\n')
  const motions = MOTIONS.map((m) => `- ${m.slug} — ${m.label}`).join('\n')
  return `# Job categories\n\n${categories}\n\n# Motions\n\n${motions}`
}

export function buildIngestRequest(jtbds: Jtbd[], document: string) {
  return {
    system: INGEST_SYSTEM,
    messages: [
      {
        role: 'user' as const,
        content: [
          // STABLE — identical for every user and every upload. Cache this.
          {
            type: 'text' as const,
            text: serializeCatalog(jtbds),
            cache_control: { type: 'ephemeral' as const },
          },
          // VOLATILE — must stay after the breakpoint.
          { type: 'text' as const, text: `# Document\n\n${document}` },
          {
            type: 'text' as const,
            text: 'Return the plays this document describes. Return only the structured object.',
          },
        ],
      },
    ],
  }
}
```

- [ ] **Step 8: Run test to verify it passes**

Run: `npx vitest run lib/ingest/__tests__/prompt.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 9: Register the call path**

In `lib/prompts/model.ts`, add `'ingest'` to the `CallPath` union, then add entries to both records:

```ts
  ingest: 'high',
```

in `EFFORT`, and in `MAX_TOKENS`:

```ts
  ingest: 16000,
```

16,000 is higher than any existing path because the output is several candidates each carrying eighteen fields; `handoff` is the current ceiling at 12,000 and emits one object. This is a starting point derived from the shape of the output, not a measurement — see Step 12.

- [ ] **Step 10: Add the request params helper**

In `lib/anthropic.ts`, add the import:

```ts
import { candidatesJsonSchema } from './ingest/schema'
```

and, following the shape of the existing helpers in that file:

```ts
export function ingestRequestParams(args: {
  system: string
  messages: Anthropic.MessageParam[]
}) {
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS.ingest,
    system: args.system,
    messages: args.messages,
    output_config: {
      effort: EFFORT.ingest,
      format: { type: 'json_schema' as const, schema: candidatesJsonSchema },
    },
  }
}
```

- [ ] **Step 11: Full suite, typecheck, build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: PASS, no type errors.

- [ ] **Step 12: Sanity-check the budget numbers**

`MAX_INPUT_CHARS` and `MAX_TOKENS.ingest` were both chosen from the shape of the data rather than measured. Run one real transcript of roughly forty minutes through `buildIngestRequest` and count the characters in the serialized blocks. Report:

- the character count of a representative transcript, and whether 120,000 is comfortably above it
- whether 16,000 output tokens plausibly fits three candidates at eighteen fields each

If either looks wrong, change the constant and say so. Do not leave a number you believe is wrong because the plan wrote it.

- [ ] **Step 13: Commit**

```bash
git add lib/ingest/schema.ts lib/ingest/__tests__/schema.test.ts \
  lib/ingest/prompt.ts lib/ingest/__tests__/prompt.test.ts \
  lib/prompts/model.ts lib/anthropic.ts
git commit -m "feat: the extraction contract for ingested playbooks

One document yields several candidates, each carrying every free-text field
of the contribute form. confidence is raw text rather than the enum so it can
hold a marker — and because rule 4 makes it always hold one, every extraction
starts quarantined by construction rather than by anyone remembering to set a
flag.

The catalog is the cache prefix and the document is the dynamic tail, matching
every other call path here."
```

---

## Task 4: Sanitizing and the save path

**Files:**
- Create: `lib/ingest/sanitize.ts`, `lib/ingest/__tests__/sanitize.test.ts`, `lib/ingest/to-row.ts`, `lib/ingest/__tests__/to-row.test.ts`, `app/api/ingest/extract/route.ts`, `app/api/ingest/save/route.ts`
- Modify: `lib/contribute/playbook-form.ts`

**Interfaces:**
- Consumes: `Candidate`, `candidatesSchema` (Task 3); `extractFromText`, `extractFromPdf` (Task 1).
- Produces: `sanitizeCandidates(candidates: Candidate[], allowedSlugs: string[]): Candidate[]` from `lib/ingest/sanitize.ts`; `candidateToRow(...)` from `lib/ingest/to-row.ts`; `preparePlaybook` gains a fifth `status` argument.

- [ ] **Step 1: Write the failing sanitize test**

Create `lib/ingest/__tests__/sanitize.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { sanitizeCandidates } from '@/lib/ingest/sanitize'
import type { Candidate } from '@/lib/ingest/schema'

const ALLOWED = ['find-first-customers', 'price-it']

function candidate(over: Partial<Candidate> = {}): Candidate {
  return {
    summary: 'Stack-first prospecting beat keyword search',
    jtbd_slug: 'find-first-customers',
    one_sentence: 'We used TheirStack to find accounts already running Segment.',
    what_we_tried: 'Pulled 200 accounts by installed tech, then wrote to the ops lead.',
    use_when: null,
    do_not_use_when: null,
    desired_outcome: null,
    progress_signals: null,
    inputs_required: null,
    outputs_produced: null,
    what_worked: null,
    what_did_not_work: null,
    evidence: null,
    confidence: '[NEED FROM YOU] how many times you have run this',
    customization: null,
    open_questions: null,
    assets_raw: null,
    motions: ['outbound'],
    ...over,
  }
}

describe('sanitizeCandidates', () => {
  it('leaves a valid candidate untouched', () => {
    const input = [candidate()]
    expect(sanitizeCandidates(input, ALLOWED)).toEqual(input)
  })

  // Same guarantee sanitizeBriefCitations gives the brief path: a slug that was
  // never supplied was never in the model's context and cannot be a real choice.
  it('drops a candidate citing a slug that was never supplied', () => {
    expect(sanitizeCandidates([candidate({ jtbd_slug: 'invented-slug' })], ALLOWED)).toEqual([])
  })

  it('keeps valid candidates while dropping invalid ones from the same batch', () => {
    const good = candidate()
    const bad = candidate({ jtbd_slug: 'ghost', summary: 'invented' })
    expect(sanitizeCandidates([good, bad], ALLOWED)).toEqual([good])
  })

  it('drops a candidate whose required fields came back blank', () => {
    expect(sanitizeCandidates([candidate({ one_sentence: '   ' })], ALLOWED)).toEqual([])
    expect(sanitizeCandidates([candidate({ what_we_tried: '' })], ALLOWED)).toEqual([])
  })

  it('drops every candidate when the catalog is empty', () => {
    expect(sanitizeCandidates([candidate()], [])).toEqual([])
  })

  it('does not mutate its input', () => {
    const input = [candidate({ motions: ['outbound', 'not-a-motion'] })]
    const before = JSON.stringify(input)
    sanitizeCandidates(input, ALLOWED)
    expect(JSON.stringify(input)).toBe(before)
  })

  it('strips motion slugs that are not real motions', () => {
    const out = sanitizeCandidates([candidate({ motions: ['outbound', 'not-a-motion'] })], ALLOWED)
    expect(out[0].motions).not.toContain('not-a-motion')
  })
})
```

The motion assertions assume `'outbound'` is a real slug in `MOTIONS`. **Read `lib/types.ts` and use two genuine slugs** — one real, one invented — rather than trusting these literals.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/ingest/__tests__/sanitize.test.ts`
Expected: FAIL — cannot resolve `@/lib/ingest/sanitize`.

- [ ] **Step 3: Write the sanitizer**

Create `lib/ingest/sanitize.ts`:

```ts
import { MOTIONS, type MotionSlug } from '@/lib/types'
import type { Candidate } from './schema'

/**
 * Drops what the model made up.
 *
 * A `jtbd_slug` outside the supplied catalog was never in the model's context,
 * so it cannot be a real choice — the same guarantee sanitizeBriefCitations
 * gives the brief path. A candidate missing a required field is not a play at
 * all: the prompt says to omit it rather than emit a thin one, and this is
 * where that instruction is enforced rather than trusted.
 *
 * Unlike the brief sanitizer there is no downgrade path. A brief's avoid point
 * survives losing its citation because the advice stands alone; a candidate
 * with an unusable category has nowhere to be filed.
 */
export function sanitizeCandidates(candidates: Candidate[], allowedSlugs: string[]): Candidate[] {
  const allowed = new Set(allowedSlugs)
  const motions = new Set<string>(MOTIONS.map((m) => m.slug))

  return candidates
    .filter((c) => allowed.has(c.jtbd_slug))
    .filter((c) => c.one_sentence.trim() !== '' && c.what_we_tried.trim() !== '')
    .map((c) => ({
      ...c,
      motions: c.motions.filter((m): m is MotionSlug => motions.has(m)),
    }))
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/ingest/__tests__/sanitize.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 5: Give `preparePlaybook` a status argument**

`preparePlaybook` in `lib/contribute/playbook-form.ts` hardcodes `status: 'published'`, which is right for a hand-typed contribution but wrong for an extraction. Rather than duplicating its twenty-five-field mapping in `lib/ingest/`, give it a parameter.

Change the signature from:

```ts
export function preparePlaybook(
  input: PlaybookFormInput,
  jtbdId: string,
  contributorId: string | null,
  companySlug: string | null,
  createdBy: string,
): PreparedContribution {
```

to:

```ts
export function preparePlaybook(
  input: PlaybookFormInput,
  jtbdId: string,
  contributorId: string | null,
  companySlug: string | null,
  createdBy: string,
  status: PlaybookStatus = 'published',
): PreparedContribution {
```

and change the row's `status: 'published'` to `status,`. Import `PlaybookStatus` from `@/lib/types`, and widen the `status` field in the `PreparedContribution` interface from the literal `'published'` to `PlaybookStatus`.

The default keeps the existing call site in `app/(app)/contribute/actions.ts` working unchanged. Verify that after the edit.

- [ ] **Step 6: Write the failing to-row test**

Create `lib/ingest/__tests__/to-row.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { candidateToRow } from '@/lib/ingest/to-row'
import type { Candidate } from '@/lib/ingest/schema'

function candidate(over: Partial<Candidate> = {}): Candidate {
  return {
    summary: 'Stack-first prospecting',
    jtbd_slug: 'find-first-customers',
    one_sentence: 'We used TheirStack to find accounts running Segment.',
    what_we_tried: 'Pulled 200 accounts, wrote to the ops lead.',
    use_when: null,
    do_not_use_when: null,
    desired_outcome: null,
    progress_signals: null,
    inputs_required: null,
    outputs_produced: null,
    what_worked: null,
    what_did_not_work: null,
    evidence: null,
    confidence: null,
    customization: null,
    open_questions: null,
    assets_raw: null,
    motions: [],
    ...over,
  }
}

const ARGS = ['jtbd-uuid', 'contributor-uuid', null, 'user-uuid'] as const

describe('candidateToRow', () => {
  // The whole quarantine turns on this: a marker anywhere means the row cannot
  // reach a prompt until a human clears it.
  it('marks a candidate with a marker as needs_review', () => {
    const out = candidateToRow(
      candidate({ confidence: '[NEED FROM YOU] how many times' }),
      ...ARGS,
    )
    expect(out.row.status).toBe('needs_review')
  })

  it('marks a candidate with a marker in any other field as needs_review', () => {
    const out = candidateToRow(candidate({ evidence: '[NEED FROM YOU] the numbers' }), ...ARGS)
    expect(out.row.status).toBe('needs_review')
  })

  // The hole this closes: normalizeConfidence(null) returns needsReview false,
  // so a candidate with merely absent confidence would otherwise publish.
  it('marks a candidate with no confidence at all as needs_review', () => {
    const out = candidateToRow(candidate({ confidence: null }), ...ARGS)
    expect(out.row.status).toBe('needs_review')
  })

  it('publishes a candidate that is complete and has a real confidence', () => {
    const out = candidateToRow(candidate({ confidence: 'Repeated successfully' }), ...ARGS)
    expect(out.row.status).toBe('published')
    expect(out.row.confidence).toBe('repeated_successfully')
  })

  it('normalizes a marker confidence to null rather than storing the marker', () => {
    const out = candidateToRow(candidate({ confidence: '[NEED FROM YOU] how many' }), ...ARGS)
    expect(out.row.confidence).toBeNull()
  })

  it('carries the ids it was given', () => {
    const out = candidateToRow(candidate(), ...ARGS)
    expect(out.row.jtbd_id).toBe('jtbd-uuid')
    expect(out.row.contributor_id).toBe('contributor-uuid')
    expect(out.row.created_by).toBe('user-uuid')
    expect(out.row.source).toBe('in_app')
  })

  it('turns assets_raw into assets', () => {
    const out = candidateToRow(candidate({ assets_raw: 'https://example.com/doc' }), ...ARGS)
    expect(out.assets.length).toBeGreaterThan(0)
  })
})
```

- [ ] **Step 7: Run test to verify it fails**

Run: `npx vitest run lib/ingest/__tests__/to-row.test.ts`
Expected: FAIL — cannot resolve `@/lib/ingest/to-row`.

- [ ] **Step 8: Write the mapper**

Create `lib/ingest/to-row.ts`:

```ts
import { preparePlaybook, type PreparedContribution } from '@/lib/contribute/playbook-form'
import { hasPlaceholder, normalizeConfidence } from '@/lib/import/normalize'
import type { Candidate } from './schema'

/**
 * Turns one extracted candidate into a playbook row.
 *
 * The status decision is the spreadsheet importer's, reused verbatim:
 * a placeholder anywhere, or a confidence that does not normalize, means
 * needs_review — which lib/retrieval/jtbd.ts already excludes from every
 * prompt. Because the prompt makes confidence always carry a marker, this
 * means an extraction is quarantined by construction rather than by anyone
 * remembering to set a flag.
 *
 * `summary` is deliberately dropped. It exists to help a human choose from a
 * list and has no meaning once the choice is made.
 */
export function candidateToRow(
  candidate: Candidate,
  jtbdId: string,
  contributorId: string | null,
  companySlug: string | null,
  createdBy: string,
): PreparedContribution {
  const confidence = normalizeConfidence(candidate.confidence)

  const freeText = [
    candidate.one_sentence,
    candidate.what_we_tried,
    candidate.use_when,
    candidate.do_not_use_when,
    candidate.desired_outcome,
    candidate.progress_signals,
    candidate.inputs_required,
    candidate.outputs_produced,
    candidate.what_worked,
    candidate.what_did_not_work,
    candidate.evidence,
    candidate.customization,
    candidate.open_questions,
    candidate.assets_raw,
  ]

  // normalizeConfidence returns needsReview: false for an ABSENT confidence.
  // That is right for the spreadsheet importer, where a blank cell is just a
  // blank cell. It is wrong here: prompt rule 4 requires the model to always
  // write a marker, so a confidence that came back empty means the model
  // ignored the rule — and publishing on the strength of that would defeat the
  // quarantine this whole design rests on. Treat missing as unreviewed.
  const confidenceMissing = !candidate.confidence?.trim()
  const needsReview = confidenceMissing || confidence.needsReview || hasPlaceholder(freeText)

  return preparePlaybook(
    {
      jtbd_id: jtbdId,
      one_sentence: candidate.one_sentence,
      what_we_tried: candidate.what_we_tried,
      use_when: candidate.use_when,
      do_not_use_when: candidate.do_not_use_when,
      desired_outcome: candidate.desired_outcome,
      progress_signals: candidate.progress_signals,
      inputs_required: candidate.inputs_required,
      outputs_produced: candidate.outputs_produced,
      what_worked: candidate.what_worked,
      what_did_not_work: candidate.what_did_not_work,
      evidence: candidate.evidence,
      confidence: confidence.value,
      customization: candidate.customization,
      open_questions: candidate.open_questions,
      assets_raw: candidate.assets_raw,
      motions: candidate.motions,
    },
    jtbdId,
    contributorId,
    companySlug,
    createdBy,
    needsReview ? 'needs_review' : 'published',
  )
}
```

Note that `preparePlaybook` takes `confidence` already normalized to the enum, so the marker never reaches the database — the marker's job is to decide status, not to be stored. The other markers **are** stored, in their own fields, which is what the human edits away.

- [ ] **Step 9: Run test to verify it passes**

Run: `npx vitest run lib/ingest/__tests__/to-row.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 10: Write the extract route**

Create `app/api/ingest/extract/route.ts`. Follow the auth and error-shape conventions of `app/api/brief/[jtbdId]/route.ts`, which is the closest existing route: it authenticates, builds a request, streams a structured-output call, and maps `refusal` / `max_tokens` / malformed JSON to distinct responses. Match that error handling exactly rather than inventing new messages.

The route:

1. Authenticates; 401 if not signed in.
2. Reads multipart form data: `file` or `text`.
3. Extracts with `extractFromPdf` / `extractFromText`; on failure returns 400 with `result.detail`.
4. Loads the catalog with `getJtbdList`.
5. Builds with `buildIngestRequest`, calls `getAnthropicClient().messages.stream(ingestRequestParams(...))`, awaits `finalMessage()`.
6. Parses with `candidatesSchema.safeParse`; 502 on failure.
7. Runs `sanitizeCandidates` against the catalog's real slugs.
8. Returns `{ candidates }` — **it writes nothing.**

Returning without persisting is what lets the selection step exist, and what lets an MCP tool call extraction without side effects.

- [ ] **Step 11: Write the save route**

Create `app/api/ingest/save/route.ts`. JSON body `{ candidates: Candidate[] }`.

1. Authenticates; 401 if not signed in.
2. Re-validates the body with `candidatesSchema` — **never trust a client-submitted candidate**, since this endpoint is reachable independently of the extract call.
3. Loads the catalog and runs `sanitizeCandidates` again, for the same reason.
4. Resolves each `jtbd_slug` to its real `jtbd_id`, and resolves the contributor via the existing `resolveContributorId` path in `app/(app)/contribute/actions.ts` — read how `submitPlaybook` does it and reuse it rather than writing a second resolver.
5. Maps each with `candidateToRow` and inserts the rows plus their motions and assets, mirroring how `submitPlaybook` inserts a prepared contribution.
6. Returns `{ saved: n }`.

If `resolveContributorId` is not exported, export it rather than duplicating it, and note the change in your report.

- [ ] **Step 12: Full suite, typecheck, build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: PASS, and both new routes in the build's route list.

- [ ] **Step 13: Commit**

```bash
git add lib/ingest/sanitize.ts lib/ingest/__tests__/sanitize.test.ts \
  lib/ingest/to-row.ts lib/ingest/__tests__/to-row.test.ts \
  lib/contribute/playbook-form.ts \
  app/api/ingest/extract/route.ts app/api/ingest/save/route.ts
git commit -m "feat: sanitize extracted candidates and save them as drafts

A jtbd_slug outside the supplied catalog was never in the model's context and
cannot be a real choice, so the candidate is dropped — the same guarantee the
brief path gets. Extract writes nothing and save re-validates from scratch,
because save is reachable without going through extract.

preparePlaybook takes a status rather than hardcoding published, so the
twenty-five-field mapping is not duplicated for the one field that differs."
```

---

## Task 5: The ingest panel and candidate selection

**Files:**
- Create: `components/IngestPanel.tsx`, `components/CandidateList.tsx`
- Modify: `app/(app)/contribute/page.tsx`

**Interfaces:**
- Consumes: `POST /api/ingest/extract`, `POST /api/ingest/save`, `POST /api/ingest/context` (Tasks 2 and 4).
- Produces: no new exports.

No tests in this task. `.test.tsx` files do not run in this project, so components stay thin and are verified by hand — that is a deliberate constraint, not an omission.

- [ ] **Step 1: Read the components you are matching**

Read `components/PlaybookForm.tsx` and `components/SuggestionCards.tsx` before writing anything. The first shows this project's form conventions — `useActionState`, error rendering, the CSS-variable palette. The second shows the in-flight ref guard that stops a double click starting two overlapping requests, which this panel needs for the same reason.

- [ ] **Step 2: Build `IngestPanel`**

A client component with:

- A textarea for pasted text and a `<input type="file" accept="application/pdf">`. Using one or the other, not both — if a file is chosen, the textarea is ignored, and the UI must say so rather than silently picking one.
- A destination choice: "A play I ran" or "Context about my company". Two radios, not a dropdown; there are two options and a dropdown hides one of them.
- A submit that posts to `/api/ingest/extract` for the play path or `/api/ingest/context` for the context path.
- An in-flight ref guard, mirroring `SuggestionCards`.
- Error rendering that shows the server's `detail` message verbatim. The extractor's messages are written for the founder and already say what to do — do not replace them with a generic string.
- On a successful context upload: a confirmation naming what improves, e.g. "Saved. Your next brief will use it."
- On a successful extraction: hand the candidates to `CandidateList`.
- Zero candidates is a normal outcome and gets its own message, not an error style: "Couldn't find a play in this — it may be too short, or not about something you ran."

- [ ] **Step 3: Build `CandidateList`**

Given candidates, render one card each with:

- the `summary` as the heading
- the proposed category title
- a count of how many fields came back as markers, e.g. "3 fields need you" — computed client-side by counting values matching `/\[NEED\b/i`
- a checkbox, checked by default

and a submit that posts the checked candidates to `/api/ingest/save`, then shows how many drafts were saved.

It does **not** link anywhere. The review list is `DraftList`, which Task 6 builds and mounts on this same page — a `router.refresh()` after a successful save surfaces the new drafts directly beneath this panel once that lands. Do not add a placeholder route or a "coming soon" affordance in the meantime; a dead destination is worse than none.

`/api/ingest/save` returns `{ saved: n }` and `n` can be lower than the number submitted, because a candidate whose insert fails is skipped. When it is short, say so plainly rather than reporting success for all of them.

Default-checked matters: the common case is keeping most of what was found, and making someone tick three boxes to accept a good extraction is friction for no gain.

- [ ] **Step 4: Mount both on the contribute page**

In `app/(app)/contribute/page.tsx`, render `IngestPanel` in its own `<section>` above the existing `PlaybookForm` section, with a short heading explaining what it is — the page currently opens straight into a seventeen-input form, and someone arriving with a transcript needs to see the shortcut before the long way.

Do not restructure the existing sections. The `CategoryProposalForm` section stays where it is.

- [ ] **Step 5: Typecheck and build**

Run: `npx tsc --noEmit && npm run build`
Expected: no errors.

- [ ] **Step 6: Run the full suite**

Run: `npm test`
Expected: PASS, unchanged count.

- [ ] **Step 7: Commit**

```bash
git add components/IngestPanel.tsx components/CandidateList.tsx \
  "app/(app)/contribute/page.tsx"
git commit -m "feat: upload panel and candidate selection on contribute

The page opened straight into a seventeen-input form; someone arriving with a
transcript could not see the shortcut. Candidates are checked by default
because the common case is keeping most of what was found."
```

---

## Task 6: Finishing a draft

**Files:**
- Create: `components/DraftList.tsx`, `app/(app)/contribute/draft/[id]/page.tsx`
- Modify: `components/PlaybookForm.tsx`, `app/(app)/contribute/actions.ts`, `app/(app)/contribute/page.tsx`

**Interfaces:**
- Consumes: drafts written by Task 4's save route.
- Produces: `updateDraftPlaybook` server action; `PlaybookForm` gains optional `initial` and `draftId` props.

This is the task the spec understated. `PlaybookForm` takes only `categories` and `submitPlaybook` always **inserts**, so "finish the draft in the normal form" needs prefill and an update path, not just a link.

- [ ] **Step 1: Give `PlaybookForm` initial values**

Change the signature from:

```tsx
export function PlaybookForm({
  categories,
}: {
  categories: { id: string; title: string }[]
}) {
```

to:

```tsx
export function PlaybookForm({
  categories,
  initial,
  draftId,
}: {
  categories: { id: string; title: string }[]
  initial?: FormValues
  draftId?: string
}) {
```

The component already derives defaults through `defaultValueOf(state.values, name)` and `checkedValues(state.values, 'motions')`. Both take a `FormValues | undefined`, so the change is to fall back to `initial` when `state.values` is absent — the same precedence `CompanySettingsForm` uses, where an echoed failed submission wins over the stored row. Read that component and match it.

When `draftId` is present the form must submit to the update action rather than the insert one, and render a hidden input carrying the id.

- [ ] **Step 2: Add the update action**

In `app/(app)/contribute/actions.ts`, add `updateDraftPlaybook`, modelled on the existing `submitPlaybook`:

1. Authenticate.
2. Parse with `parsePlaybookForm` — the same validation, so a draft cannot be published in a state a typed contribution could not reach.
3. Read the draft id from the form data and confirm the row exists, is `needs_review`, and was created by this user. **A user must not be able to edit somebody else's playbook by posting its id.** RLS is not sufficient on its own here; check `created_by` explicitly and return the same generic error for both "not found" and "not yours", so the endpoint does not confirm the existence of rows the caller cannot see.
4. Recompute status the same way ingestion does: `hasPlaceholder` over the free-text values plus `normalizeConfidence`. Clearing the markers is what publishes it; leaving one keeps it `needs_review`. Do not simply set `'published'` — that would let a half-finished draft into every prompt.
5. Update the row, replace its motions and assets, and revalidate.

- [ ] **Step 3: Build the draft page**

Create `app/(app)/contribute/draft/[id]/page.tsx`: load the draft, confirm it belongs to the caller, convert the row into `FormValues`, and render `PlaybookForm` with `initial` and `draftId`. A draft that is missing or not the caller's gets a plain "not found" — not a redirect to the list, which would leak that the id exists.

- [ ] **Step 4: Build `DraftList`**

Create `components/DraftList.tsx`: the caller's own `needs_review` playbooks, each showing its `one_sentence`, its category, and how many fields still carry markers, linking to `/contribute/draft/<id>`. Include a discard action that deletes the draft — an extraction that turned out to be wrong should not be permanent.

Render nothing at all when there are no drafts. An empty "Needs your review (0)" panel is noise on a page someone opened to write a playbook.

- [ ] **Step 5: Mount it**

In `app/(app)/contribute/page.tsx`, load the caller's `needs_review` playbooks and render `DraftList` between `IngestPanel` and `PlaybookForm`.

- [ ] **Step 6: Full suite, typecheck, build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: PASS, no type errors, and `/contribute/draft/[id]` in the route list.

- [ ] **Step 7: Commit**

```bash
git add components/DraftList.tsx components/PlaybookForm.tsx \
  "app/(app)/contribute/draft/[id]/page.tsx" \
  "app/(app)/contribute/actions.ts" "app/(app)/contribute/page.tsx"
git commit -m "feat: finish an extracted draft in the normal form

PlaybookForm only ever inserted, so finishing a draft needed prefill and an
update path rather than a link. Status is recomputed on save from the same
placeholder rules ingestion uses: clearing the markers is what publishes it,
and a draft with one left stays out of every prompt.

Ownership is checked explicitly rather than left to RLS, and a draft that is
not yours reads as not found so the endpoint does not confirm it exists."
```

---

## Task 7: Let RLS permit what this phase does

**Files:**
- Create: `supabase/migrations/2026-08-06-ingest-drafts-rls.sql`
- Modify: `supabase/schema.sql`, `app/(app)/contribute/actions.ts`, `app/(app)/contribute/draft/[id]/page.tsx`, `components/DraftList.tsx`

**Interfaces:**
- Consumes: everything Tasks 4 and 6 built.
- Produces: no new exports.

**Why this task exists.** The plan asserted this phase needed no migration. That was wrong, and Task 6 found it. As the schema stands:

- `contribute_playbook` (INSERT) has `with check (… and status = 'published' …)`, so **every `needs_review` insert from `/api/ingest/save` is silently rejected** against a real database. No test catches it, because the suite never touches Postgres.
- `kb_read on playbooks` (SELECT) is `using (status = 'published')`, so a draft is **invisible to the person who created it**.
- There is **no UPDATE policy on `playbooks` at all**, so finishing a draft cannot write.
- There are **no DELETE policies on `playbook_motions` or `assets`**, so a draft's motions and assets cannot be replaced on save.

Task 6 worked around the read and write paths with the service-role client, which bypasses RLS entirely and leaves its own ownership check as the only barrier between one founder and another's drafts. Rayyan ruled that RLS should stay load-bearing instead. This task adds the policies and takes the service client back out.

- [ ] **Step 1: Write the migration**

Create `supabase/migrations/2026-08-06-ingest-drafts-rls.sql`:

```sql
-- Ingestion writes playbooks as needs_review so an unfinished draft cannot
-- reach a prompt. The contribute policies predate that idea and assume every
-- in-app playbook is born published, so as written they reject the insert,
-- hide the row from its own author, and offer no way to finish it. These four
-- changes let a founder create, read, finish, and re-file their own drafts —
-- and nobody else's.

-- 1. Inserting a draft. Widened from status = 'published' only.
drop policy if exists contribute_playbook on playbooks;
create policy contribute_playbook on playbooks for insert to authenticated
  with check (
    source = 'in_app'
    and status in ('published', 'needs_review')
    and source_hash is null
    and created_by = auth.uid()
  );

-- 2. Reading your own drafts. Additive: kb_read still exposes every published
--    playbook to everyone, and Postgres ORs permissive policies together, so
--    this widens visibility to your own drafts and nothing else.
drop policy if exists own_drafts_read on playbooks;
create policy own_drafts_read on playbooks for select to authenticated
  using (status = 'needs_review' and created_by = auth.uid());

-- 3. Finishing a draft. `using` restricts this to drafts you created, so a
--    published playbook cannot be edited through this path; `with check`
--    governs what the row may become, and pinning created_by there stops the
--    row being handed to someone else on the way out.
drop policy if exists contribute_playbook_update on playbooks;
create policy contribute_playbook_update on playbooks for update to authenticated
  using (source = 'in_app' and status = 'needs_review' and created_by = auth.uid())
  with check (source = 'in_app' and source_hash is null and created_by = auth.uid());

-- 4. Replacing a draft's motions and assets on save. The subqueries read
--    playbooks under the caller's own RLS, so policy 2 is what makes a draft
--    reachable here at all.
drop policy if exists contribute_playbook_motions_delete on playbook_motions;
create policy contribute_playbook_motions_delete on playbook_motions for delete to authenticated
  using (
    playbook_id in (
      select id from playbooks where source = 'in_app' and created_by = auth.uid()
    )
  );

drop policy if exists contribute_assets_delete on assets;
create policy contribute_assets_delete on assets for delete to authenticated
  using (
    playbook_id in (
      select id from playbooks where source = 'in_app' and created_by = auth.uid()
    )
  );
```

- [ ] **Step 2: Mirror the policies into `schema.sql`**

Apply the same four changes to `supabase/schema.sql` so a fresh database matches. Replace the existing `contribute_playbook` policy in place rather than appending a second definition, and add the four new policies beside the contribute policies they belong with — not at the end of the file. Omit every `drop policy if exists` line: `schema.sql` builds a fresh database where there is nothing to drop.

- [ ] **Step 3: Take the service client back out**

In `app/(app)/contribute/actions.ts`, `app/(app)/contribute/draft/[id]/page.tsx`, and `components/DraftList.tsx`, replace the service-role client with the request-scoped `createServerClient()` on every path Task 6 introduced it for.

**Keep the explicit `created_by` ownership check.** It is now defence in depth rather than the only defence, and it is also what lets the action return a deliberate "not found" for a draft that is not yours. Removing it would make the failure mode a silent zero-row update instead of an honest error.

Do not touch `createServiceClient` usages that predate this branch — `submitPlaybook` and the category-proposal paths use it for their own reasons. Check `git log -p` for the line if you are unsure whether a usage is yours.

- [ ] **Step 4: Full suite, typecheck, build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: PASS, no type errors, `/contribute/draft/[id]` still listed.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/2026-08-06-ingest-drafts-rls.sql supabase/schema.sql \
  "app/(app)/contribute/actions.ts" "app/(app)/contribute/draft/[id]/page.tsx" \
  components/DraftList.tsx
git commit -m "fix: let RLS permit the drafts this phase creates

The contribute policies predate needs_review and assume every in-app playbook
is born published, so they rejected the insert outright, hid the row from its
own author, and offered no way to finish it — a failure invisible to the test
suite, which never touches Postgres.

Four policies: insert your own draft, read your own draft, update your own
draft, and replace its motions and assets. The service-role client Task 6
reached for comes back out, so ownership is enforced by the database again
rather than by application code alone."
```

**Note for the operator:** `supabase/migrations/2026-08-06-ingest-drafts-rls.sql` must be applied by Rayyan before ingestion works at all. Until it is, saving a draft fails silently. Flag it the moment the file exists.

---

## Final verification

- [ ] `npm test` — all green
- [ ] `npx tsc --noEmit` — clean
- [ ] `npm run build` — succeeds, with `/api/ingest/extract`, `/api/ingest/save`, `/api/ingest/context`, and `/contribute/draft/[id]` all listed
- [ ] No `lib/ingest/` module imports from `next/*` or React — the Phase 7 MCP server depends on this:

      ```bash
      grep -rn "from 'next\|from \"next\|from 'react\|from \"react" lib/ingest/
      ```

      Expected: no output.
- [ ] The budget numbers from Task 3 Step 12 were checked against a real transcript, and either confirmed or changed
- [ ] **The cache breakpoint actually caches.** `claude-sonnet-5` will not cache a prefix below 1024 tokens, and below it the API silently reports `cache_creation_input_tokens: 0` — no error, just no caching, forever. The prefix here is `INGEST_SYSTEM` plus the catalog block and nothing else, measured at roughly 3,600 characters, which straddles the threshold. Upload the same document twice and read `usage.cache_read_input_tokens` on the second call. If it is zero, the breakpoint is decorative: either the catalog needs to carry more, or `cache_control` should come off rather than implying a saving that is not happening. Record the measured number either way.
- [ ] Manual pass (Rayyan):
  - paste a real meeting transcript → candidates appear with sensible summaries → keep two → both land in "Needs your review"
  - open one → the form is prefilled → markers are visible in their fields → clear them and pick a confidence → it publishes and appears in the library
  - leave a marker in place → it saves and stays in the review list, and does **not** appear in a brief for its category
  - upload a scanned PDF → the message says the PDF has no selectable text, not "extraction failed"
  - upload a positioning doc as company context → the next brief reflects it
  - discard a draft → it disappears

## Deliberately not built

- **DOCX and PPTX.** PDF covers doc and deck for anyone who exports to share. Each additional parser is a dependency for a narrower case.
- **OCR.** A scanned PDF is detected and reported; making it readable is a different problem.
- **Storing original files.** Parsed in the request and discarded — no bucket, no bucket policies, no orphaned-file cleanup, no second place company data lives.
- **A `playbook_drafts` table.** `needs_review` playbooks are already excluded from every prompt, so the `playbooks` table is the drafts table.
- **Re-running extraction on a saved draft.** Would need the original document, which is not kept. Re-upload instead.
