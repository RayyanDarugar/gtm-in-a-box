# GTM-in-a-Box Phase 2b — The Contribution Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the loop the product was designed around — let anyone in the hive contribute a playbook from inside the app, and propose a new GTM category for the owner to approve.

**Architecture:** Contributed playbooks reuse the importer's existing normalization so an in-app row is indistinguishable from a sheet row downstream. Proposed categories land in the same `jtbd` table behind a new `status` column and are invisible to the library, chat classification, and suggestions until approved. Approval is owner-gated by an email allowlist and performed with the service-role client.

**Tech Stack:** Next.js 16 (App Router) · React 19 · Tailwind 4 · Supabase · Zod 4 · Vitest

**Spec:** `docs/superpowers/specs/2026-08-03-gtm-in-a-box-design.md` (§7.8; category proposals are an approved extension beyond it)
**Prior plans:** `docs/superpowers/plans/2026-08-03-gtm-in-a-box-foundation.md`, `docs/superpowers/plans/2026-08-04-gtm-in-a-box-dashboard.md`

## Global Constraints

- **Every knowledge-base table is currently SELECT-only.** `grep -c "for insert" supabase/schema.sql` returns 0. Contribute cannot work until Task 1 adds INSERT policies. This is the same class of failure as the Phase 1 signup bootstrap, which silently could not write until it was routed around RLS.
- **Contributed playbooks are `source: 'in_app'` and `source_hash: null`.** The importer's reconciliation delete is scoped to `source = 'sheet'`, so contributions survive every re-import. Never set `source: 'sheet'` on a contributed row.
- **Proposed categories must never reach an LLM prompt, the library grid, or the classification catalog.** A proposal is a suggestion to the owner, not hive knowledge.
- **Reuse `lib/import/normalize.ts`.** It exports `normalizeConfidence`, `splitMotions`, `extractAssets`, `slugify`, `normalizeName`, `hasPlaceholder`, `rowHash`, `type AssetKind`. Do not write a second normalizer — a contributed row must be normalized identically to an imported one or the two will diverge.
- **`SUPABASE_SERVICE_ROLE_KEY` is used in exactly one place in this plan:** the approval action, which must bypass RLS to publish another user's proposal. Everywhere else uses the request-scoped anon client so RLS applies.
- **Every route and server action returns JSON or a handled state on every failure path.** Six instances of an unhandled throw surfacing as an HTML 500 have already been found in this codebase. `getJtbdList`, `getJtbdBySlug`, `getPlaybooksForJtbd`, and `getHiveDirectory` all throw.
- **Model constants come from `lib/prompts/model.ts`.** No Anthropic call is added in this plan.
- **Enum values are exactly** — `confidence`: `unproven` | `directional` | `validated_once` | `repeated_successfully`; `playbooks.status`: `published` | `needs_review`; new `jtbd.status`: `published` | `proposed`.
- **Commit after every task.** Conventional prefixes.

## Existing modules this plan builds on

| Module | Exports used here |
|---|---|
| `lib/import/normalize.ts` | `normalizeConfidence`, `splitMotions`, `extractAssets`, `slugify`, `normalizeName` |
| `lib/retrieval/jtbd.ts` | `getJtbdList`, `getJtbdBySlug`, `getPlaybooksForJtbd`, `JtbdSummary`, `PLAYBOOK_SELECT`, `mapPlaybookRow` |
| `lib/types.ts` | `Jtbd`, `Org`, `Playbook`, `Contributor`, `Confidence`, `MotionSlug`, `MOTIONS`, `STAGES`, `COMPANY_TYPES` |
| `lib/brand.ts` | `CONFIDENCE_TOKENS`, `CONFIDENCE_ORDER`, `confidenceRank` |
| `lib/supabase/server.ts` / `service.ts` | `createServerClient()` (async), `createServiceClient()` |
| `lib/import/seed.ts` | `UNCATEGORIZED_SLUG`, `STAGE_GROUPS` |

Live data: 16 `jtbd` rows (15 library + `uncategorized`), 34 playbooks (24 published / 10 quarantined), 9 companies, 5 contributors, 3 orgs.

---

## File Structure

```
supabase/schema.sql              (modified) jtbd.status + proposed_by; INSERT policies
lib/contribute/
  playbook-form.ts               form → prepared playbook row (pure, TDD)
  category-form.ts               form → prepared jtbd proposal (pure, TDD)
  admin.ts                       isAdmin(email) — env allowlist
lib/retrieval/jtbd.ts            (modified) exclude proposals everywhere
app/contribute/
  page.tsx                       tabbed: playbook | propose a category
  actions.ts                     both server actions
app/admin/proposals/
  page.tsx                       owner-only review screen
  actions.ts                     approve / merge / reject
components/
  PlaybookForm.tsx
  CategoryProposalForm.tsx
```

---

### Task 1: Schema — proposal status and INSERT policies

**Files:**
- Modify: `supabase/schema.sql`
- Create: `supabase/migrations/2026-08-04-contribute.sql`

**Interfaces:**
- Consumes: nothing
- Produces: `jtbd.status`, `jtbd.proposed_by`; INSERT policies on `playbooks`, `playbook_motions`, `assets`, `contributors`, `jtbd`

- [ ] **Step 1: Write the migration**

Create `supabase/migrations/2026-08-04-contribute.sql`:

```sql
-- ---------- proposal support on jtbd ----------
alter table jtbd add column status text not null default 'published'
  check (status in ('published', 'proposed'));
alter table jtbd add column proposed_by uuid references profiles(id) on delete set null;
create index jtbd_status_idx on jtbd (status);

-- ---------- a founder may see published categories, plus their own proposals ----------
drop policy kb_read on jtbd;
create policy kb_read on jtbd for select to authenticated
  using (status = 'published' or proposed_by = auth.uid());

create policy propose_jtbd on jtbd for insert to authenticated
  with check (status = 'proposed' and proposed_by = auth.uid());

-- ---------- contribution: authenticated users may add in_app playbooks ----------
create policy contribute_playbook on playbooks for insert to authenticated
  with check (source = 'in_app' and status = 'published' and source_hash is null);

create policy contribute_playbook_motions on playbook_motions for insert to authenticated
  with check (
    playbook_id in (select id from playbooks where source = 'in_app')
  );

create policy contribute_assets on assets for insert to authenticated
  with check (
    playbook_id in (select id from playbooks where source = 'in_app')
  );

create policy contribute_contributor on contributors for insert to authenticated
  with check (true);
```

Apply the same changes to `supabase/schema.sql` so a fresh database matches: add the two columns to the `create table jtbd` block, replace the `kb_read on jtbd` policy line, and append the five new policies alongside the existing ones.

- [ ] **Step 2: Apply to the live database**

Run the migration file's contents in the Supabase SQL editor.

- [ ] **Step 3: Verify it applied and that nothing regressed**

In the SQL editor:

```sql
select status, count(*) from jtbd group by status;
select count(*) from playbooks where status = 'published';
select policyname, cmd from pg_policies
where tablename in ('jtbd','playbooks','playbook_motions','assets','contributors')
order by tablename, cmd;
```

Expected: all 16 `jtbd` rows are `published` (the default backfills existing rows); 24 published playbooks, unchanged; and INSERT policies now present on all five tables.

- [ ] **Step 4: Commit**

```bash
git add supabase/schema.sql supabase/migrations/2026-08-04-contribute.sql
git commit -m "feat: add jtbd proposal status and contribution INSERT policies"
```

---

### Task 2: Keep proposals out of the library, chat, and suggestions

A proposed category exists in the same table the whole product reads from. Every read path has to exclude it.

**Files:**
- Modify: `lib/retrieval/jtbd.ts`, `app/api/chat/route.ts`
- Test: `lib/retrieval/__tests__/jtbd.test.ts` (extend — do not replace)

**Interfaces:**
- Consumes: Task 1
- Produces: `getJtbdList`, `getJtbdBySlug` filtered to published; `getProposals(db)` for the admin screen

- [ ] **Step 1: Write the failing test**

Append to `lib/retrieval/__tests__/jtbd.test.ts`:

```ts
import { PUBLISHED_JTBD_FILTER } from '@/lib/retrieval/jtbd'

describe('proposal exclusion', () => {
  it('exposes the published-status filter value used by every read path', () => {
    expect(PUBLISHED_JTBD_FILTER).toBe('published')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/retrieval/__tests__/jtbd.test.ts`
Expected: FAIL — `PUBLISHED_JTBD_FILTER` is not exported.

- [ ] **Step 3: Write minimal implementation**

In `lib/retrieval/jtbd.ts`, add near the top:

```ts
/** Only published categories are part of the product. Proposals are invisible
 *  until the owner approves them — they must never reach the library grid,
 *  the classification catalog, or a brief. */
export const PUBLISHED_JTBD_FILTER = 'published'
```

Then add `.eq('status', PUBLISHED_JTBD_FILTER)` to the `jtbd` query inside `getJtbdList`, and to the query inside `getJtbdBySlug`. Leave the existing `UNCATEGORIZED_SLUG` exclusion in both exactly as it is.

Add a new export for the admin screen:

```ts
export interface JtbdProposal extends Jtbd {
  status: string
  proposed_by: string | null
}

/** Proposals only. Used by the owner-gated review screen. */
export async function getProposals(db: SupabaseClient): Promise<JtbdProposal[]> {
  const { data, error } = await db
    .from('jtbd')
    .select('*')
    .eq('status', 'proposed')
    .order('title')
  if (error) throw new Error(`getProposals: ${error.message}`)
  return (data ?? []) as JtbdProposal[]
}
```

In `app/api/chat/route.ts`, the classification catalog is built from a direct `jtbd` query. Add `.eq('status', 'published')` to it, alongside the existing `UNCATEGORIZED_SLUG` filter.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test && npx tsc --noEmit`
Expected: all existing tests plus the new one pass; tsc clean.

- [ ] **Step 5: Verify against the live database**

Write a throwaway script that inserts a `jtbd` row with `status: 'proposed'` via the service client, then confirms: `getJtbdList` does not return it; `getJtbdBySlug` returns null for its slug; and a direct query of the chat route's catalog filter excludes it. Delete the test row and the script afterwards. Report the results.

- [ ] **Step 6: Commit**

```bash
git add lib/retrieval/jtbd.ts lib/retrieval/__tests__/jtbd.test.ts app/api/chat/route.ts
git commit -m "feat: exclude proposed categories from library, chat, and suggestions"
```

---

### Task 3: Playbook form validation

The 20 fields from the source spreadsheet, validated and normalized identically to an imported row.

**Files:**
- Create: `lib/contribute/playbook-form.ts`
- Test: `lib/contribute/__tests__/playbook-form.test.ts`

**Interfaces:**
- Consumes: `normalizeConfidence`, `splitMotions`, `extractAssets` from `lib/import/normalize.ts`
- Produces:
  - `playbookFormSchema` (Zod)
  - `type PlaybookFormInput`
  - `parsePlaybookForm(form: FormData): { ok: true; value: PlaybookFormInput } | { ok: false; errors: Record<string, string> }`
  - `preparePlaybook(input, jtbdId, contributorId, companySlug): { row; motions; assets }`

- [ ] **Step 1: Write the failing test**

Create `lib/contribute/__tests__/playbook-form.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { parsePlaybookForm, preparePlaybook } from '@/lib/contribute/playbook-form'

function fd(entries: [string, string][]): FormData {
  const f = new FormData()
  for (const [k, v] of entries) f.append(k, v)
  return f
}

const MINIMAL: [string, string][] = [
  ['jtbd_id', 'j1'],
  ['one_sentence', 'Build a list from tech-stack signals.'],
  ['what_we_tried', 'TheirStack search, then Apollo qualification.'],
]

describe('parsePlaybookForm', () => {
  it('accepts the minimum viable contribution', () => {
    const r = parsePlaybookForm(fd(MINIMAL))
    expect(r.ok).toBe(true)
  })

  it('rejects a missing one_sentence — it is the card title', () => {
    const r = parsePlaybookForm(fd([['jtbd_id', 'j1'], ['what_we_tried', 'x']]))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.one_sentence).toBeTruthy()
  })

  it('rejects a missing what_we_tried — a playbook with no story is not a playbook', () => {
    const r = parsePlaybookForm(fd([['jtbd_id', 'j1'], ['one_sentence', 'x']]))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.what_we_tried).toBeTruthy()
  })

  it('rejects a missing jtbd_id', () => {
    const r = parsePlaybookForm(fd([['one_sentence', 'x'], ['what_we_tried', 'y']]))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.jtbd_id).toBeTruthy()
  })

  it('treats blank optional fields as null rather than empty strings', () => {
    const r = parsePlaybookForm(fd([...MINIMAL, ['evidence', '   ']]))
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.evidence).toBeNull()
  })

  it('collects multi-select motions', () => {
    const r = parsePlaybookForm(
      fd([...MINIMAL, ['motions', 'outbound-sales-led'], ['motions', 'plg-self-serve']]),
    )
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.motions).toEqual(['outbound-sales-led', 'plg-self-serve'])
  })

  it('drops a motion slug that is not in the taxonomy', () => {
    const r = parsePlaybookForm(fd([...MINIMAL, ['motions', 'not-a-motion']]))
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.motions).toEqual([])
  })

  it('rejects a confidence value outside the enum', () => {
    const r = parsePlaybookForm(fd([...MINIMAL, ['confidence', 'very-sure']]))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.confidence).toBeTruthy()
  })

  it('accepts every real confidence value', () => {
    for (const c of ['unproven', 'directional', 'validated_once', 'repeated_successfully']) {
      const r = parsePlaybookForm(fd([...MINIMAL, ['confidence', c]]))
      expect(r.ok).toBe(true)
    }
  })
})

describe('preparePlaybook', () => {
  const input = parsePlaybookForm(
    fd([
      ...MINIMAL,
      ['confidence', 'directional'],
      ['motions', 'outbound-sales-led'],
      ['assets', 'https://app.gohawser.ai/signin and some notes'],
      ['do_not_use_when', 'High volume — build agentic infra instead.'],
    ]),
  )

  it('marks the row as an in-app contribution, never a sheet row', () => {
    if (!input.ok) throw new Error('fixture failed to parse')
    const p = preparePlaybook(input.value, 'j1', 'c1', 'kana')
    expect(p.row.source).toBe('in_app')
    expect(p.row.source_hash).toBeNull()
  })

  it('publishes immediately — contributions are not quarantined', () => {
    if (!input.ok) throw new Error('fixture failed to parse')
    expect(preparePlaybook(input.value, 'j1', 'c1', 'kana').row.status).toBe('published')
  })

  it('extracts asset urls using the importer normalizer', () => {
    if (!input.ok) throw new Error('fixture failed to parse')
    const p = preparePlaybook(input.value, 'j1', 'c1', 'kana')
    expect(p.assets.some((a) => a.url === 'https://app.gohawser.ai/signin')).toBe(true)
  })

  it('carries the motions through', () => {
    if (!input.ok) throw new Error('fixture failed to parse')
    expect(preparePlaybook(input.value, 'j1', 'c1', 'kana').motions).toEqual([
      'outbound-sales-led',
    ])
  })

  it('preserves do_not_use_when — it is the field that stops bad recommendations', () => {
    if (!input.ok) throw new Error('fixture failed to parse')
    const p = preparePlaybook(input.value, 'j1', 'c1', 'kana')
    expect(p.row.do_not_use_when).toContain('agentic infra')
  })

  it('tolerates a null company slug', () => {
    if (!input.ok) throw new Error('fixture failed to parse')
    expect(preparePlaybook(input.value, 'j1', 'c1', null).row.company_slug).toBeNull()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/contribute/__tests__/playbook-form.test.ts`
Expected: FAIL — `Cannot find module '@/lib/contribute/playbook-form'`

- [ ] **Step 3: Write minimal implementation**

Create `lib/contribute/playbook-form.ts`:

```ts
import { z } from 'zod'
import { extractAssets, type AssetKind } from '@/lib/import/normalize'
import { MOTIONS, type Confidence, type MotionSlug } from '@/lib/types'

const CONFIDENCE_VALUES = [
  'unproven',
  'directional',
  'validated_once',
  'repeated_successfully',
] as const

export const playbookFormSchema = z.object({
  jtbd_id: z.string().min(1),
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
  confidence: z.enum(CONFIDENCE_VALUES).nullable(),
  customization: z.string().nullable(),
  open_questions: z.string().nullable(),
  assets_raw: z.string().nullable(),
  motions: z.array(z.string()),
})

export type PlaybookFormInput = z.infer<typeof playbookFormSchema>

function text(form: FormData, key: string): string | null {
  const raw = form.get(key)
  if (typeof raw !== 'string') return null
  const t = raw.trim()
  return t.length ? t : null
}

export function parsePlaybookForm(
  form: FormData,
): { ok: true; value: PlaybookFormInput } | { ok: false; errors: Record<string, string> } {
  const validMotions = new Set(MOTIONS.map((m) => m.slug))
  const candidate = {
    jtbd_id: text(form, 'jtbd_id') ?? '',
    one_sentence: text(form, 'one_sentence') ?? '',
    what_we_tried: text(form, 'what_we_tried') ?? '',
    use_when: text(form, 'use_when'),
    do_not_use_when: text(form, 'do_not_use_when'),
    desired_outcome: text(form, 'desired_outcome'),
    progress_signals: text(form, 'progress_signals'),
    inputs_required: text(form, 'inputs_required'),
    outputs_produced: text(form, 'outputs_produced'),
    what_worked: text(form, 'what_worked'),
    what_did_not_work: text(form, 'what_did_not_work'),
    evidence: text(form, 'evidence'),
    confidence: text(form, 'confidence'),
    customization: text(form, 'customization'),
    open_questions: text(form, 'open_questions'),
    assets_raw: text(form, 'assets'),
    motions: form
      .getAll('motions')
      .filter((v): v is string => typeof v === 'string')
      .filter((v) => validMotions.has(v as MotionSlug)),
  }

  const parsed = playbookFormSchema.safeParse(candidate)
  if (parsed.success) return { ok: true, value: parsed.data }

  const errors: Record<string, string> = {}
  for (const issue of parsed.error.issues) {
    const key = String(issue.path[0] ?? 'form')
    if (!errors[key]) errors[key] = issue.message
  }
  return { ok: false, errors }
}

export interface PreparedContribution {
  row: {
    source: 'in_app'
    source_hash: null
    status: 'published'
    visibility: string
    contributor_id: string | null
    company_slug: string | null
    jtbd_id: string
    motion_raw: string | null
    one_sentence: string
    what_we_tried: string | null
    use_when: string | null
    do_not_use_when: string | null
    desired_outcome: string | null
    progress_signals: string | null
    inputs_required: string | null
    outputs_produced: string | null
    what_worked: string | null
    what_did_not_work: string | null
    evidence: string | null
    confidence: Confidence | null
    customization: string | null
    owner_reviewed: string | null
    open_questions: string | null
  }
  motions: MotionSlug[]
  assets: { url: string | null; label: string; kind: AssetKind }[]
}

export function preparePlaybook(
  input: PlaybookFormInput,
  jtbdId: string,
  contributorId: string | null,
  companySlug: string | null,
): PreparedContribution {
  return {
    row: {
      source: 'in_app',
      source_hash: null,
      status: 'published',
      visibility: 'public',
      contributor_id: contributorId,
      company_slug: companySlug,
      jtbd_id: jtbdId,
      motion_raw: input.motions.length ? input.motions.join(', ') : null,
      one_sentence: input.one_sentence,
      what_we_tried: input.what_we_tried,
      use_when: input.use_when,
      do_not_use_when: input.do_not_use_when,
      desired_outcome: input.desired_outcome,
      progress_signals: input.progress_signals,
      inputs_required: input.inputs_required,
      outputs_produced: input.outputs_produced,
      what_worked: input.what_worked,
      what_did_not_work: input.what_did_not_work,
      evidence: input.evidence,
      confidence: input.confidence,
      customization: input.customization,
      owner_reviewed: null,
      open_questions: input.open_questions,
    },
    motions: input.motions as MotionSlug[],
    assets: extractAssets(input.assets_raw),
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/contribute/__tests__/playbook-form.test.ts && npx tsc --noEmit`
Expected: 15 tests pass; tsc clean.

- [ ] **Step 5: Commit**

```bash
git add lib/contribute/playbook-form.ts lib/contribute/__tests__/playbook-form.test.ts
git commit -m "feat: add contributed-playbook form validation"
```

---

### Task 4: Category proposal validation and the admin gate

**Files:**
- Create: `lib/contribute/category-form.ts`, `lib/contribute/admin.ts`
- Test: `lib/contribute/__tests__/category-form.test.ts`, `lib/contribute/__tests__/admin.test.ts`

**Interfaces:**
- Consumes: `slugify` from `lib/import/normalize.ts`; `STAGE_GROUPS` from `lib/import/seed.ts`
- Produces:
  - `STAGE_GROUP_OPTIONS: string[]`
  - `parseCategoryForm(form)` → `{ ok, value } | { ok: false, errors }`
  - `prepareProposal(input, userId)` → the `jtbd` insert row
  - `isAdmin(email: string | null | undefined): boolean`

- [ ] **Step 1: Write the failing tests**

Create `lib/contribute/__tests__/category-form.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  parseCategoryForm,
  prepareProposal,
  STAGE_GROUP_OPTIONS,
} from '@/lib/contribute/category-form'

function fd(entries: [string, string][]): FormData {
  const f = new FormData()
  for (const [k, v] of entries) f.append(k, v)
  return f
}

const OK: [string, string][] = [
  ['title', 'Pricing and packaging'],
  ['so_that', 'Decide what to charge before you have customers'],
  ['stage_group', 'Foundation'],
]

describe('STAGE_GROUP_OPTIONS', () => {
  it('offers exactly the eight bands the library groups by', () => {
    expect(STAGE_GROUP_OPTIONS).toEqual([
      'Foundation',
      'Discovery',
      'Presence',
      'Demand',
      'Pipeline',
      'Partnerships',
      'Operations',
      'Measurement',
    ])
  })
})

describe('parseCategoryForm', () => {
  it('accepts a well-formed proposal', () => {
    expect(parseCategoryForm(fd(OK)).ok).toBe(true)
  })

  it('requires a title', () => {
    const r = parseCategoryForm(fd([['so_that', 'x'], ['stage_group', 'Foundation']]))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.title).toBeTruthy()
  })

  it('requires a so_that — the plain-language reason the job exists', () => {
    const r = parseCategoryForm(fd([['title', 'x'], ['stage_group', 'Foundation']]))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.so_that).toBeTruthy()
  })

  it('rejects a stage group that is not one of the eight', () => {
    const r = parseCategoryForm(fd([...OK.slice(0, 2), ['stage_group', 'Vibes']]))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.stage_group).toBeTruthy()
  })
})

describe('prepareProposal', () => {
  it('slugs the title', () => {
    const r = parseCategoryForm(fd(OK))
    if (!r.ok) throw new Error('fixture failed')
    expect(prepareProposal(r.value, 'u1').slug).toBe('pricing-and-packaging')
  })

  it('always lands as proposed, never published', () => {
    const r = parseCategoryForm(fd(OK))
    if (!r.ok) throw new Error('fixture failed')
    expect(prepareProposal(r.value, 'u1').status).toBe('proposed')
  })

  it('records who proposed it', () => {
    const r = parseCategoryForm(fd(OK))
    if (!r.ok) throw new Error('fixture failed')
    expect(prepareProposal(r.value, 'u1').proposed_by).toBe('u1')
  })

  it('sorts proposals after every real category', () => {
    const r = parseCategoryForm(fd(OK))
    if (!r.ok) throw new Error('fixture failed')
    expect(prepareProposal(r.value, 'u1').sort_order).toBeGreaterThan(900)
  })
})
```

Create `lib/contribute/__tests__/admin.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isAdmin } from '@/lib/contribute/admin'

const ORIGINAL = process.env.ADMIN_EMAILS

afterEach(() => {
  process.env.ADMIN_EMAILS = ORIGINAL
})

describe('isAdmin', () => {
  it('matches an allowlisted email', () => {
    process.env.ADMIN_EMAILS = 'a@example.com,b@example.com'
    expect(isAdmin('b@example.com')).toBe(true)
  })

  it('is case-insensitive and whitespace-tolerant', () => {
    process.env.ADMIN_EMAILS = ' A@Example.com , b@example.com '
    expect(isAdmin('a@example.COM')).toBe(true)
  })

  it('rejects a non-listed email', () => {
    process.env.ADMIN_EMAILS = 'a@example.com'
    expect(isAdmin('c@example.com')).toBe(false)
  })

  it('denies everyone when the allowlist is unset — fail closed, never open', () => {
    delete process.env.ADMIN_EMAILS
    expect(isAdmin('a@example.com')).toBe(false)
  })

  it('denies an empty allowlist', () => {
    process.env.ADMIN_EMAILS = '   '
    expect(isAdmin('a@example.com')).toBe(false)
  })

  it('denies null and undefined', () => {
    process.env.ADMIN_EMAILS = 'a@example.com'
    expect(isAdmin(null)).toBe(false)
    expect(isAdmin(undefined)).toBe(false)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run lib/contribute/__tests__/`
Expected: FAIL — both modules missing.

- [ ] **Step 3: Write minimal implementation**

Create `lib/contribute/category-form.ts`:

```ts
import { z } from 'zod'
import { slugify } from '@/lib/import/normalize'

/** The eight bands the library groups categories under. */
export const STAGE_GROUP_OPTIONS = [
  'Foundation',
  'Discovery',
  'Presence',
  'Demand',
  'Pipeline',
  'Partnerships',
  'Operations',
  'Measurement',
] as const

export const categoryFormSchema = z.object({
  title: z.string().min(1),
  so_that: z.string().min(1),
  stage_group: z.enum(STAGE_GROUP_OPTIONS),
  rationale: z.string().nullable(),
})

export type CategoryFormInput = z.infer<typeof categoryFormSchema>

function text(form: FormData, key: string): string | null {
  const raw = form.get(key)
  if (typeof raw !== 'string') return null
  const t = raw.trim()
  return t.length ? t : null
}

export function parseCategoryForm(
  form: FormData,
): { ok: true; value: CategoryFormInput } | { ok: false; errors: Record<string, string> } {
  const parsed = categoryFormSchema.safeParse({
    title: text(form, 'title') ?? '',
    so_that: text(form, 'so_that') ?? '',
    stage_group: text(form, 'stage_group') ?? '',
    rationale: text(form, 'rationale'),
  })
  if (parsed.success) return { ok: true, value: parsed.data }

  const errors: Record<string, string> = {}
  for (const issue of parsed.error.issues) {
    const key = String(issue.path[0] ?? 'form')
    if (!errors[key]) errors[key] = issue.message
  }
  return { ok: false, errors }
}

/** Proposals sort after every seeded category (999 is the uncategorized bucket). */
const PROPOSAL_SORT_ORDER = 1000

export function prepareProposal(input: CategoryFormInput, userId: string) {
  return {
    slug: slugify(input.title),
    title: input.title,
    so_that: input.so_that,
    stage_group: input.stage_group,
    sort_order: PROPOSAL_SORT_ORDER,
    status: 'proposed' as const,
    proposed_by: userId,
    guide_md: input.rationale,
  }
}
```

Create `lib/contribute/admin.ts`:

```ts
/**
 * Owner gate for approving category proposals.
 * Fails CLOSED: an unset or empty allowlist denies everyone, so a
 * misconfigured deploy cannot silently hand approval rights to all users.
 */
export function isAdmin(email: string | null | undefined): boolean {
  if (!email) return false
  const raw = process.env.ADMIN_EMAILS
  if (!raw || !raw.trim()) return false
  const allowed = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
  if (allowed.length === 0) return false
  return allowed.includes(email.trim().toLowerCase())
}
```

Add `ADMIN_EMAILS=` to `.env.example` with a comment explaining it is a comma-separated allowlist and that leaving it unset disables approvals entirely.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run lib/contribute/__tests__/ && npx tsc --noEmit`
Expected: 10 new tests pass; tsc clean.

- [ ] **Step 5: Commit**

```bash
git add lib/contribute/category-form.ts lib/contribute/admin.ts lib/contribute/__tests__/category-form.test.ts lib/contribute/__tests__/admin.test.ts .env.example
git commit -m "feat: add category proposal validation and owner allowlist gate"
```

---

### Task 5: Contribute server actions

**Files:**
- Create: `app/contribute/actions.ts`

**Interfaces:**
- Consumes: Tasks 3–4; `normalizeName` from `lib/import/normalize.ts`
- Produces: `submitPlaybook(prevState, formData)`, `proposeCategory(prevState, formData)` — both `useActionState`-compatible

- [ ] **Step 1: Write the actions**

Create `app/contribute/actions.ts`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'
import { normalizeName } from '@/lib/import/normalize'
import { parsePlaybookForm, preparePlaybook } from '@/lib/contribute/playbook-form'
import { parseCategoryForm, prepareProposal } from '@/lib/contribute/category-form'

export type ActionState = { error?: string; fieldErrors?: Record<string, string>; ok?: string }

/**
 * Resolve — or create — the contributors row for the signed-in user, so an
 * in-app contribution shows a real name in the library and the hive directory
 * exactly like an imported one.
 */
async function resolveContributorId(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  displayName: string,
): Promise<string | null> {
  const normalized = normalizeName(displayName)
  if (!normalized) return null

  const { data: existing } = await supabase
    .from('contributors')
    .select('id')
    .eq('normalized_name', normalized)
    .maybeSingle()
  if (existing) return existing.id as string

  const { data: created, error } = await supabase
    .from('contributors')
    .insert({ name: displayName.trim(), normalized_name: normalized })
    .select('id')
    .single()
  if (error || !created) return null
  return created.id as string
}

export async function submitPlaybook(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = parsePlaybookForm(formData)
  if (!parsed.ok) {
    return { error: 'Some fields need attention.', fieldErrors: parsed.errors }
  }

  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Your session expired. Sign in and try again.' }

    const { data: profile } = await supabase
      .from('profiles')
      .select('org_id, full_name, email')
      .eq('id', user.id)
      .maybeSingle()
    if (!profile) return { error: 'Your session expired. Sign in and try again.' }

    const { data: org } = await supabase
      .from('orgs').select('slug').eq('id', profile.org_id).maybeSingle()

    const displayName = (profile.full_name as string | null) ?? (profile.email as string)
    const contributorId = await resolveContributorId(supabase, displayName)

    // The category must exist AND be published — a proposal is not a valid home.
    const { data: jtbd } = await supabase
      .from('jtbd')
      .select('id')
      .eq('id', parsed.value.jtbd_id)
      .eq('status', 'published')
      .maybeSingle()
    if (!jtbd) return { error: 'That category is no longer available. Pick another.' }

    const prepared = preparePlaybook(
      parsed.value,
      jtbd.id as string,
      contributorId,
      (org?.slug as string | undefined) ?? null,
    )

    const { data: inserted, error: insertErr } = await supabase
      .from('playbooks')
      .insert(prepared.row)
      .select('id')
      .single()
    if (insertErr || !inserted) {
      return { error: insertErr?.message ?? 'Could not save your playbook.' }
    }
    const playbookId = inserted.id as string

    if (prepared.motions.length) {
      const { error } = await supabase
        .from('playbook_motions')
        .insert(prepared.motions.map((m) => ({ playbook_id: playbookId, motion_slug: m })))
      if (error) return { error: `Playbook saved, but motions failed: ${error.message}` }
    }

    if (prepared.assets.length) {
      const { error } = await supabase
        .from('assets')
        .insert(prepared.assets.map((a) => ({ playbook_id: playbookId, ...a })))
      if (error) return { error: `Playbook saved, but assets failed: ${error.message}` }
    }

    revalidatePath('/dashboard')
    revalidatePath('/hive')
    return { ok: 'Thanks — your playbook is live in the library.' }
  } catch {
    return { error: 'Something went wrong saving your playbook. Try again.' }
  }
}

export async function proposeCategory(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = parseCategoryForm(formData)
  if (!parsed.ok) {
    return { error: 'Some fields need attention.', fieldErrors: parsed.errors }
  }

  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Your session expired. Sign in and try again.' }

    const proposal = prepareProposal(parsed.value, user.id)

    const { data: clash } = await supabase
      .from('jtbd').select('id, title, status').eq('slug', proposal.slug).maybeSingle()
    if (clash) {
      return clash.status === 'published'
        ? { error: `"${clash.title}" already exists. Contribute a playbook to it instead.` }
        : { error: 'That category has already been proposed and is awaiting review.' }
    }

    const { error } = await supabase.from('jtbd').insert(proposal)
    if (error) return { error: error.message }

    return { ok: 'Proposed. It will appear in the library once it is approved.' }
  } catch {
    return { error: 'Something went wrong sending your proposal. Try again.' }
  }
}
```

- [ ] **Step 2: Verify it type-checks and builds**

Run: `npx tsc --noEmit && npm run build`
Expected: both clean.

- [ ] **Step 3: Commit**

```bash
git add app/contribute/actions.ts
git commit -m "feat: add contribute server actions for playbooks and proposals"
```

---

### Task 6: Contribute page

**Files:**
- Create: `app/contribute/page.tsx`, `components/PlaybookForm.tsx`, `components/CategoryProposalForm.tsx`
- Modify: `app/dashboard/page.tsx` (add a nav link)

**Interfaces:**
- Consumes: Task 5 actions; `getJtbdList` from `lib/retrieval/jtbd.ts`; `MOTIONS` and `CONFIDENCE_TOKENS`
- Produces: `/contribute`

- [ ] **Step 1: Write the playbook form**

**Copy the exact structure of `app/onboarding/page.tsx`** — it is a client component using `useActionState` over a server action, with labelled fields, a select, and a checkbox group, and it already renders an error above the submit button. That file is the pattern; this form is the same shape with more fields.

Create `components/PlaybookForm.tsx` as a client component using `useActionState(submitPlaybook, {})`.

Here is the worked skeleton plus the first three fields. **Every remaining field follows the `Field` / `Area` pattern shown — repeat it, do not invent a different one:**

```tsx
'use client'

import { useActionState } from 'react'
import { submitPlaybook, type ActionState } from '@/app/contribute/actions'
import { CONFIDENCE_TOKENS, CONFIDENCE_ORDER } from '@/lib/brand'
import { MOTIONS } from '@/lib/types'

function Field({
  name, label, help, error, children,
}: {
  name: string; label: string; help?: string; error?: string; children: React.ReactNode
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-semibold">{label}</span>
      {help && <span className="text-sm text-[var(--ink-muted)]">{help}</span>}
      {children}
      {error && <span className="text-sm text-red-600">{error}</span>}
    </label>
  )
}

function Area({ name, rows = 2 }: { name: string; rows?: number }) {
  return (
    <textarea
      name={name}
      rows={rows}
      className="rounded border border-[var(--border)] p-2"
    />
  )
}

export function PlaybookForm({
  categories,
}: {
  categories: { id: string; title: string }[]
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(submitPlaybook, {})
  const fe = state.fieldErrors ?? {}

  if (state.ok) {
    return (
      <p className="rounded-lg border-2 p-6" style={{ borderColor: 'var(--mint)' }}>
        {state.ok}
      </p>
    )
  }

  return (
    <form action={action} className="flex flex-col gap-5">
      <Field name="jtbd_id" label="Which job does this belong to?" error={fe.jtbd_id}>
        <select name="jtbd_id" required className="rounded border border-[var(--border)] p-2">
          <option value="">Choose a category…</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.title}</option>
          ))}
        </select>
      </Field>

      <Field
        name="one_sentence"
        label="In one sentence, what does this help someone accomplish?"
        error={fe.one_sentence}
      >
        <input
          name="one_sentence"
          required
          className="rounded border border-[var(--border)] p-2"
        />
      </Field>

      <Field
        name="what_we_tried"
        label="What you did — the story"
        help="Workflow, tools used, what actually happened. Long is good."
        error={fe.what_we_tried}
      >
        <Area name="what_we_tried" rows={6} />
      </Field>

      {/* …remaining fields below, same pattern… */}

      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      <button
        type="submit"
        disabled={pending}
        className="rounded p-3 font-medium text-white disabled:opacity-50"
        style={{ background: 'var(--navy)' }}
      >
        {pending ? 'Saving…' : 'Contribute this playbook'}
      </button>
    </form>
  )
}
```

Render the remaining fields in this order, all using `Field` + `Area` exactly as above:

- `jtbd_id` — a `<select>` of published categories, passed in as a prop `categories: { id: string; title: string }[]`
- `one_sentence` — text input, required, labelled "In one sentence, what does this help someone accomplish?"
- `what_we_tried` — textarea rows 6, required, labelled "What you did — the story. Workflow, tools, what actually happened."
- `use_when` / `do_not_use_when` — two textareas, rows 3. Label the second "Do NOT use this when" and add helper text: "This is the field that stops someone burning a week on the wrong approach."
- `desired_outcome`, `progress_signals`, `inputs_required`, `outputs_produced`, `what_worked`, `what_did_not_work`, `evidence` — textareas rows 2
- `confidence` — `<select>` with an empty default plus the four values, using `CONFIDENCE_TOKENS[level].label` as the option text
- `motions` — checkbox group over `MOTIONS`, excluding the `all` and `other` slugs
- `assets` — textarea rows 2, helper text "Links to templates, prompts, tools, examples, or code. Paste them however you like."
- `customization`, `open_questions` — textareas rows 2

Render `state.fieldErrors[name]` beneath the corresponding input when present, `state.error` above the submit button, and `state.ok` as a success banner that replaces the form.

Use brand CSS variables (`--border`, `--surface`, `--navy`, `--ink-muted`, `--font-space-mono`) — no hardcoded hex.

- [ ] **Step 2: Write the proposal form**

Create `components/CategoryProposalForm.tsx` — a client component using `useActionState(proposeCategory, {})`. **Reuse the exact `Field` helper and the error / success / pending rendering from `PlaybookForm.tsx` above** (export `Field` from that file and import it, rather than defining a second copy). Fields:

- `title` — text input, required
- `so_that` — text input, required, labelled "So that… (finish the sentence a founder would)"
- `stage_group` — `<select>` over `STAGE_GROUP_OPTIONS`
- `rationale` — textarea rows 3, optional, labelled "Why doesn't an existing category cover this?"

Above the form, render a short note: "New categories are reviewed before they appear in the library. If an existing category is close, contributing a playbook to it is more useful than a near-duplicate."

Same error/success rendering as the playbook form.

- [ ] **Step 3: Write the page**

Create `app/contribute/page.tsx` — a server component that:

1. Gets the session and profile; `redirect('/sign-in')` when either is missing.
2. Calls `getJtbdList(supabase)` **inside a try/catch**, rendering a plain readable failure state on error rather than throwing. This is the seventh place in this codebase where an unwrapped throwing helper has caused an unhandled 500 — do not add an eighth.
3. Maps the result to `{ id, title }` and passes it to `PlaybookForm`.
4. Renders both forms under headings — "Contribute a playbook" and "Propose a new category" — with the playbook form first and visually primary.
5. Links back to `/dashboard`.

Then add a `/contribute` link to the dashboard header in `app/dashboard/page.tsx`, next to the existing `/hive` link.

- [ ] **Step 4: Verify**

Run `npm test`, `npx tsc --noEmit`, `npm run build` — all clean, `/contribute` in the route list.

Then, with a real session (create the test user via `admin.auth.admin.createUser`, never `auth.signUp`; kill stale dev servers first and use `PORT=3456`):

1. Submit a playbook against a real category. Confirm it appears in that category's library page, that the contributor name shows, and that it appears on `/hive`.
2. Confirm the row has `source = 'in_app'`, `source_hash = null`, `status = 'published'`.
3. Submit a proposal. Confirm it does **not** appear in the library grid, is **not** returned by `getJtbdBySlug`, and is **not** in the chat classification catalog.
4. Submit the same proposal twice and confirm the second is rejected with the "already been proposed" message.
5. Try to contribute a playbook whose `jtbd_id` is a proposed category by editing the form value — confirm it is rejected.
6. **Re-run the importer** (`npm run import -- "$(ls brand-files/*.xlsx | head -1)"`) and confirm the contributed playbook and the proposal both survive, and the playbook count is 34 sheet rows plus your contribution.
7. Delete the test playbook, proposal, contributor row, user, org, and profile. Confirm 34 playbooks remain.

- [ ] **Step 5: Commit**

```bash
git add app/contribute components/PlaybookForm.tsx components/CategoryProposalForm.tsx app/dashboard/page.tsx
git commit -m "feat: add contribute page for playbooks and category proposals"
```

---

### Task 7: Owner review screen

**Files:**
- Create: `app/admin/proposals/page.tsx`, `app/admin/proposals/actions.ts`

**Interfaces:**
- Consumes: `isAdmin` (Task 4), `getProposals` (Task 2), `createServiceClient`
- Produces: `/admin/proposals`; `approveProposal`, `rejectProposal`, `mergeProposal` actions

- [ ] **Step 1: Write the actions**

Create `app/admin/proposals/actions.ts`. The gate is the security-critical part, so it is written out here — **every action must open with exactly this shape**, and the service client must never be constructed before `isAdmin` has passed:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { isAdmin } from '@/lib/contribute/admin'
import type { ActionState } from '@/app/contribute/actions'

/** Returns the admin's service client, or an error state. Never returns a
 *  client to a non-admin — the service client bypasses RLS entirely. */
async function requireAdmin():
  Promise<{ ok: true; admin: ReturnType<typeof createServiceClient> } | { ok: false; state: ActionState }> {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, state: { error: 'Your session expired.' } }

  const { data: profile } = await supabase
    .from('profiles').select('email').eq('id', user.id).maybeSingle()
  if (!profile || !isAdmin(profile.email as string)) {
    return { ok: false, state: { error: 'Only the workspace owner can review proposals.' } }
  }
  return { ok: true, admin: createServiceClient() }
}
```

Then implement the three actions on top of it:

- `approveProposal(prevState, formData)` — reads `id`, sets `status = 'published'` and `sort_order` to `(max published sort_order) + 1`, then `revalidatePath('/dashboard')`.
- `rejectProposal(prevState, formData)` — reads `id`, deletes the row. Only ever deletes rows whose `status = 'proposed'` — scope the delete with `.eq('status','proposed')` so a bug can never remove a live category.
- `mergeProposal(prevState, formData)` — reads `id` and `target_jtbd_id`; reassigns any playbooks pointing at the proposal to the target, then deletes the proposal (again scoped to `status = 'proposed'`).

Every path returns `{ error }` or `{ ok }`; none may throw.

- [ ] **Step 2: Write the page**

Create `app/admin/proposals/page.tsx` — a server component that:

1. Gets the session and profile; `redirect('/sign-in')` when missing.
2. Calls `isAdmin(profile.email)`; when false, renders a plain "This page is for the workspace owner." message and nothing else. **Do not** redirect to `/dashboard` — a silent redirect makes a misconfigured `ADMIN_EMAILS` look like a broken link rather than a permissions state.
3. Calls `getProposals(supabase)` inside a try/catch with a readable failure state.
4. Renders each proposal with its title, so-that, chosen stage band, rationale, and proposer; plus Approve, Reject, and a Merge-into-`<select>` of published categories.
5. Renders an empty state when there are no proposals.

- [ ] **Step 3: Verify**

`npm test`, `npx tsc --noEmit`, `npm run build` all clean.

With a real session and `ADMIN_EMAILS` set to that user in `.env.local`:
1. Create a proposal, confirm it appears at `/admin/proposals`.
2. Approve it; confirm it now appears in the library grid, is returned by `getJtbdBySlug`, and is in the chat classification catalog.
3. Create a second proposal and reject it; confirm the row is gone and no published category was affected.
4. **Unset `ADMIN_EMAILS`, restart the server, and confirm `/admin/proposals` renders the owner-only message** and that calling the approve action still refuses. This is the fail-closed check — verify it rather than assuming.
5. Confirm a non-admin signed-in user sees the owner-only message.
6. Clean up all test data; confirm 16 `jtbd` rows and 34 playbooks remain.

- [ ] **Step 4: Commit**

```bash
git add app/admin
git commit -m "feat: add owner-gated category proposal review screen"
```

---

## Definition of Done

- [ ] `npm test` passes — 161 existing plus 25 new
- [ ] `npx tsc --noEmit` and `npm run build` both clean
- [ ] A signed-in user can contribute a playbook and see it in the library and on `/hive` immediately
- [ ] A contributed playbook survives a re-import of the source spreadsheet
- [ ] A proposed category is invisible in the library, in `getJtbdBySlug`, and in the chat classification catalog
- [ ] Approving a proposal makes it appear in all three
- [ ] `/admin/proposals` refuses everyone when `ADMIN_EMAILS` is unset — verified, not assumed
- [ ] No route or server component in the diff calls a throwing helper without a wrapper
