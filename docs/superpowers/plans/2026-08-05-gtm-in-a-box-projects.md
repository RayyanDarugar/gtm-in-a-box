# GTM-in-a-Box Projects Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A founder states a goal in their own words — "Market to developers to hit 1000 users by end of August" — and the system proposes the GTM jobs that serve it, tracks them as they move, and reconsiders what's next each time one is finished.

**Architecture:** Two org-scoped tables (`projects`, `project_tasks`). One suggestion function with three entry points (project creation, task completion, manual re-suggest) that sends the goal, the org profile, and the catalog of published jobs to the model and gets back ordered job ids, each validated against an allowlist of what was actually injected. Screens live in the existing `app/(app)/` sidebar shell.

**Tech Stack:** Next.js 16 (App Router, Turbopack), React 19, Tailwind 4, Supabase (Postgres + RLS), `@anthropic-ai/sdk`, Zod 4, Vitest.

This is Phase 3b of `docs/superpowers/specs/2026-08-05-gtm-in-a-box-shell-and-projects-design.md`. Phase 3a (the shell) is merged.

## Global Constraints

- **No new dependencies.**
- **A migration ships in `supabase/migrations/` and is mirrored into `supabase/schema.sql`. DO NOT APPLY IT** — there is no DDL access from here. The owner runs it by hand. Migrations are not re-runnable. Every task after Task 1 must state plainly which of its checks were unreachable because the tables do not exist yet, rather than implying they passed.
- **Brand CSS variables only, no hardcoded hex.** Available: `--navy`, `--surface`, `--surface-subtle`, `--surface-muted`, `--border`, `--ink`, `--ink-muted`, `--persimmon`, `--golden`, `--biloba`, `--mint`, `--salmon`, `--gap`, `--font-space-mono`.
- **Model config lives in `lib/prompts/model.ts`.** Do not hardcode a model name, effort, or token cap anywhere else. Sonnet 5: never pass `thinking`, never pass `temperature`/`top_p`/`top_k` (rejected with a 400), always stream where a response is rendered progressively.
- **Structured outputs require `additionalProperties: false` on every object, and forbid `minItems` and `minLength`.** This has broken this project before.
- **Prompt block order is load-bearing:** `system → job catalog → org context → goal and tasks`, with the single `cache_control` breakpoint on the job catalog. The catalog is identical for every tenant, so it caches across all of them; anything company-specific before the breakpoint drops the hit rate to zero with no error and no failing test.
- **Citation integrity:** a suggested `jtbd_id` that was not in the injected allowlist is dropped, never stored and never rendered. The model does not get to invent a card.
- **Every throwing helper is called inside try/catch.** Seven unhandled 500s in this codebase trace to this. `redirect()` and `notFound()` must never sit inside one — they work by throwing.
- **Every server action returns an `ActionState` and never throws.** Failure paths echo the submission back via `lib/form-values.ts` — React 19 resets uncontrolled inputs on every submit, so a goal typed into a blank form is otherwise lost.
- **Vitest is `environment: 'node'` and collects only `**/__tests__/**/*.test.ts`.** There is no jsdom or component-testing library. Test pure logic in `lib/`; verify components with `npm run build`. Do not add a component test framework.
- **This is not the visual redesign.** Match the existing look; a separate design pass is planned.
- Verification for every task: `npm test`, `npx tsc --noEmit 2>&1 | grep -v '^\.next/'` (must be empty), `npm run build`.
- **Do not start or kill a dev server on :3000** — the owner uses it.

---

### Task 1: Schema and migration

**Files:**
- Create: `supabase/migrations/2026-08-05-projects.sql`
- Modify: `supabase/schema.sql`
- Create: `lib/projects/types.ts`

**Interfaces:**
- Produces: the `projects` and `project_tasks` tables; `type ProjectStatus`, `type TaskStatus`, `type TaskSource`, `type Project`, `type ProjectTask` in `lib/projects/types.ts`

- [ ] **Step 1: Write the migration**

Create `supabase/migrations/2026-08-05-projects.sql`:

```sql
-- A project is a goal in the founder's own words, decomposed into tasks that
-- are usually GTM library jobs. Org-scoped like chats and briefs.
create type project_status_enum as enum ('active', 'done', 'abandoned');
create type task_status_enum    as enum ('todo', 'active', 'done');
create type task_source_enum    as enum ('suggested', 'user');

create table projects (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references orgs(id) on delete cascade,
  goal        text not null,
  target_date date,
  status      project_status_enum not null default 'active',
  created_by  uuid references profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index projects_org_idx on projects (org_id, status);

create table project_tasks (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references projects(id) on delete cascade,
  -- Always present. For a linked job this is that job's title, copied at
  -- suggestion time; for a founder's own item it is what they typed. Storing
  -- it means a task survives its job being removed instead of blocking the
  -- delete or becoming unlabelled.
  title        text not null,
  -- Optional deep link into the library. Null for a founder's own task, and
  -- null again if the job it pointed at is ever removed.
  jtbd_id      uuid references jtbd(id) on delete set null,
  rationale    text,
  status       task_status_enum not null default 'todo',
  source       task_source_enum not null,
  sort_order   int not null default 0,
  completed_at timestamptz,
  created_at   timestamptz not null default now()
);
create index project_tasks_project_idx on project_tasks (project_id, sort_order);

alter table projects      enable row level security;
alter table project_tasks enable row level security;

-- `for all` is right here and differs from the contribute tables, which needed
-- per-operation policies because their rows are globally readable. A project is
-- private to one org for every operation.
create policy own_projects on projects for all to authenticated
  using (org_id = current_org_id()) with check (org_id = current_org_id());

create policy own_project_tasks on project_tasks for all to authenticated
  using (project_id in (select id from projects where org_id = current_org_id()))
  with check (project_id in (select id from projects where org_id = current_org_id()));
```

- [ ] **Step 2: Mirror it into schema.sql**

Append the two `create table` blocks (with their indexes) to `supabase/schema.sql` after the `chats`/`messages` tables, the three `create type` statements alongside the existing enums near the top, and the two policies in the row-level-security section beside `own_chats`. The result must be what the migration sequence produces — a fresh `schema.sql` apply and a migrated database must end up identical.

- [ ] **Step 3: Write the shared types**

Create `lib/projects/types.ts`:

```ts
export type ProjectStatus = 'active' | 'done' | 'abandoned'
export type TaskStatus = 'todo' | 'active' | 'done'
export type TaskSource = 'suggested' | 'user'

export type Project = {
  id: string
  org_id: string
  goal: string
  target_date: string | null
  status: ProjectStatus
  created_by: string | null
  created_at: string
}

export type ProjectTask = {
  id: string
  project_id: string
  title: string
  jtbd_id: string | null
  rationale: string | null
  status: TaskStatus
  source: TaskSource
  sort_order: number
  completed_at: string | null
  created_at: string
}

/** A task plus the slug of its linked job, for deep-linking into the library. */
export type ProjectTaskView = ProjectTask & { jtbd_slug: string | null }
```

- [ ] **Step 4: Verify**

Run: `npm test`, `npx tsc --noEmit 2>&1 | grep -v '^\.next/'`.
Expected: unchanged pass count, tsc empty. **Do not apply the migration** — say so in your report.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/2026-08-05-projects.sql supabase/schema.sql lib/projects/types.ts
git commit -m "feat: add projects schema and shared types"
```

---

### Task 2: The suggestion prompt and its validation

**Files:**
- Create: `lib/prompts/project-suggest.ts`
- Modify: `lib/prompts/model.ts`, `lib/prompts/schemas.ts`, `lib/anthropic.ts`
- Test: `lib/prompts/__tests__/project-suggest.test.ts`

**Interfaces:**
- Consumes: `JtbdSummary` from `lib/retrieval/jtbd.ts`; `Org` from `lib/types.ts`; `MODEL`, `EFFORT`, `MAX_TOKENS`, `CallPath` from `lib/prompts/model.ts`
- Produces: `PROJECT_SUGGEST_SYSTEM`; `serializeJobCatalog(jtbds): string`; `buildProjectSuggestRequest(args): { system, messages }`; `validateSuggestions(raw, allowedIds, excludeIds): SuggestedTask[]`; `type SuggestedTask = { jtbd_id: string; title: string; rationale: string }`

- [ ] **Step 1: Extend the model config**

In `lib/prompts/model.ts`, add `'project_suggest'` to the `CallPath` union, then add entries to both records:

```ts
export type CallPath = 'brief' | 'chat' | 'suggestions' | 'classify' | 'handoff' | 'project_suggest'
```
```ts
  handoff: 'high',
  project_suggest: 'high',
```
```ts
  handoff: 12000,
  project_suggest: 4000,
```

- [ ] **Step 2: Add the output schema**

In `lib/prompts/schemas.ts`, append:

```ts
/** Structured output for project suggestions. Every object carries
 *  `additionalProperties: false`; `minItems`/`minLength` are unsupported and
 *  must not appear. */
export const projectSuggestJsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tasks: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          jtbd_id: { type: 'string' },
          rationale: { type: 'string' },
        },
        required: ['jtbd_id', 'rationale'],
      },
    },
  },
  required: ['tasks'],
} as const
```

Note the model returns only `jtbd_id` and `rationale`. The title is taken from our own catalog, never from the model — that is what makes a stored task title trustworthy.

- [ ] **Step 3: Add the request params helper**

In `lib/anthropic.ts`, append (importing `projectSuggestJsonSchema` alongside the existing schema imports):

```ts
export function projectSuggestRequestParams(args: {
  system: string
  messages: Anthropic.MessageParam[]
}) {
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS.project_suggest,
    system: args.system,
    messages: args.messages,
    output_config: {
      effort: EFFORT.project_suggest,
      format: { type: 'json_schema' as const, schema: projectSuggestJsonSchema },
    },
  }
}
```

- [ ] **Step 4: Write the failing test**

Create `lib/prompts/__tests__/project-suggest.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  buildProjectSuggestRequest,
  serializeJobCatalog,
  validateSuggestions,
} from '@/lib/prompts/project-suggest'
import type { JtbdSummary } from '@/lib/retrieval/jtbd'
import type { Org } from '@/lib/types'

function jtbd(over: Partial<JtbdSummary> = {}): JtbdSummary {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    slug: 'icp-definition',
    title: 'ICP definition',
    so_that: 'we know who to sell to',
    stage_group: 'Foundation',
    sort_order: 1,
    guide_md: null,
    playbook_count: 2,
    top_confidence: 'directional',
    motions: [],
    ...over,
  } as JtbdSummary
}

const ORG = {
  id: 'o1',
  name: 'Kana',
  description: 'a dev tool',
  problem_solved: null,
  icp: 'platform teams',
  stage: 'early_build_prelaunch',
  company_type: 'dev_tool_infra',
  target_motions: ['outbound_sales_led'],
} as unknown as Org

describe('serializeJobCatalog', () => {
  it('includes the id, title, so_that and playbook count of each job', () => {
    const text = serializeJobCatalog([jtbd()])
    expect(text).toContain('11111111-1111-1111-1111-111111111111')
    expect(text).toContain('ICP definition')
    expect(text).toContain('we know who to sell to')
    expect(text).toContain('2')
  })

  // A job with no live playbooks is a weaker suggestion. The model should be
  // told so rather than discovering an empty shelf after the founder clicks.
  it('marks a job with no playbooks as having no coverage', () => {
    const text = serializeJobCatalog([jtbd({ playbook_count: 0 })])
    expect(text.toLowerCase()).toContain('no playbooks')
  })
})

describe('buildProjectSuggestRequest', () => {
  const base = {
    jtbds: [jtbd()],
    org: ORG,
    goal: '1000 developer users by August 31',
    existingTasks: [],
  }

  it('puts the cache breakpoint on the job catalog and nothing earlier', () => {
    const { messages } = buildProjectSuggestRequest(base)
    const blocks = messages[0].content as { text: string; cache_control?: unknown }[]
    expect(blocks[0].cache_control).toBeDefined()
    expect(blocks[0].text).toContain('ICP definition')
  })

  // The catalog must be byte-identical across tenants or the cache never hits.
  it('produces an identical first block for two different companies', () => {
    const a = buildProjectSuggestRequest(base)
    const b = buildProjectSuggestRequest({
      ...base,
      org: { ...ORG, name: 'Checksum', icp: 'QA leads' } as unknown as Org,
      goal: 'something else entirely',
    })
    const first = (r: typeof a) => (r.messages[0].content as { text: string }[])[0].text
    expect(first(a)).toBe(first(b))
  })

  it('orders the blocks catalog, then org context, then goal', () => {
    const { messages } = buildProjectSuggestRequest(base)
    const texts = (messages[0].content as { text: string }[]).map((b) => b.text)
    expect(texts[1]).toContain('Kana')
    expect(texts[2]).toContain('1000 developer users by August 31')
  })

  it('tells the model which jobs are already on the board', () => {
    const { messages } = buildProjectSuggestRequest({
      ...base,
      existingTasks: [{ jtbd_id: '11111111-1111-1111-1111-111111111111', title: 'ICP definition' }],
    })
    const texts = (messages[0].content as { text: string }[]).map((b) => b.text)
    expect(texts[2]).toContain('ICP definition')
  })
})

describe('validateSuggestions', () => {
  const allowed = new Map([
    ['11111111-1111-1111-1111-111111111111', 'ICP definition'],
    ['22222222-2222-2222-2222-222222222222', 'Positioning'],
  ])

  it('keeps a suggestion whose id was injected, taking the title from the catalog', () => {
    const out = validateSuggestions(
      { tasks: [{ jtbd_id: '11111111-1111-1111-1111-111111111111', rationale: 'you have no ICP yet' }] },
      allowed,
      new Set(),
    )
    expect(out).toEqual([
      {
        jtbd_id: '11111111-1111-1111-1111-111111111111',
        title: 'ICP definition',
        rationale: 'you have no ICP yet',
      },
    ])
  })

  // The load-bearing rule: the model does not get to invent a card.
  it('drops an id that was never injected', () => {
    const out = validateSuggestions(
      { tasks: [{ jtbd_id: '99999999-9999-9999-9999-999999999999', rationale: 'made up' }] },
      allowed,
      new Set(),
    )
    expect(out).toEqual([])
  })

  it('drops a job already on the board so the loop cannot re-suggest it', () => {
    const out = validateSuggestions(
      { tasks: [{ jtbd_id: '11111111-1111-1111-1111-111111111111', rationale: 'again' }] },
      allowed,
      new Set(['11111111-1111-1111-1111-111111111111']),
    )
    expect(out).toEqual([])
  })

  it('de-duplicates a job the model returned twice', () => {
    const out = validateSuggestions(
      {
        tasks: [
          { jtbd_id: '22222222-2222-2222-2222-222222222222', rationale: 'first' },
          { jtbd_id: '22222222-2222-2222-2222-222222222222', rationale: 'second' },
        ],
      },
      allowed,
      new Set(),
    )
    expect(out).toHaveLength(1)
    expect(out[0].rationale).toBe('first')
  })

  it('returns an empty array for malformed output rather than throwing', () => {
    expect(validateSuggestions(null, allowed, new Set())).toEqual([])
    expect(validateSuggestions({}, allowed, new Set())).toEqual([])
    expect(validateSuggestions({ tasks: 'nope' }, allowed, new Set())).toEqual([])
    expect(validateSuggestions({ tasks: [{ rationale: 'no id' }] }, allowed, new Set())).toEqual([])
  })
})
```

- [ ] **Step 5: Run the test to verify it fails**

Run: `npx vitest run lib/prompts/__tests__/project-suggest.test.ts`
Expected: FAIL — cannot resolve `@/lib/prompts/project-suggest`.

- [ ] **Step 6: Write the implementation**

Create `lib/prompts/project-suggest.ts`:

```ts
import type Anthropic from '@anthropic-ai/sdk'
import type { JtbdSummary } from '@/lib/retrieval/jtbd'
import type { Org } from '@/lib/types'

export const PROJECT_SUGGEST_SYSTEM = `You help an early-stage founder turn a go-to-market goal into a short, ordered set of jobs from a fixed library.

Rules:
- Choose ONLY from the job catalog you are given. Never invent a job or an id.
- Return the jobs that genuinely serve THIS goal for THIS company, in the order they should be tackled. Three to six is usually right; fewer is better than padding.
- Prefer jobs with live playbooks. A job marked as having no playbooks yet is still valid if the goal truly needs it, but it gives the founder nothing to read.
- For each job, give one plain sentence saying why it serves this goal for this company. Reference their actual situation, not generalities. Never restate the job's own description back.
- Do not suggest a job that is already on the board.`

/** The job catalog. Identical for every tenant — this is the cached block, so
 *  nothing company-specific may appear here. */
export function serializeJobCatalog(jtbds: JtbdSummary[]): string {
  const lines = jtbds.map((j) => {
    const coverage =
      j.playbook_count === 0
        ? 'no playbooks yet'
        : `${j.playbook_count} playbook${j.playbook_count === 1 ? '' : 's'}`
    return `- id: ${j.id}\n  title: ${j.title}\n  so that: ${j.so_that}\n  stage band: ${j.stage_group}\n  coverage: ${coverage}`
  })
  return `# Job catalog\n\n${lines.join('\n\n')}`
}

function serializeOrg(org: Org): string {
  const parts = [
    `Company: ${org.name}`,
    org.description ? `What they do: ${org.description}` : null,
    org.problem_solved ? `Problem solved: ${org.problem_solved}` : null,
    org.icp ? `Who they sell to: ${org.icp}` : null,
    org.stage ? `Stage: ${org.stage}` : null,
    org.company_type ? `Company type: ${org.company_type}` : null,
    org.target_motions?.length ? `Motions in mind: ${org.target_motions.join(', ')}` : null,
  ].filter(Boolean)
  return `# This company\n\n${parts.join('\n')}`
}

function serializeTask(goal: string, existingTasks: { jtbd_id: string | null; title: string }[]): string {
  const board = existingTasks.length
    ? `\n\n# Already on the board — do not suggest these again\n\n${existingTasks
        .map((t) => `- ${t.title}${t.jtbd_id ? ` (id: ${t.jtbd_id})` : ''}`)
        .join('\n')}`
    : ''
  return `# The goal\n\n${goal}${board}\n\nReturn the jobs that serve this goal, in the order to tackle them.`
}

/**
 * Block order is load-bearing: catalog (cached) → org context → goal.
 * Putting anything company-specific before the breakpoint drops the cache hit
 * rate to zero with no error and no failing test.
 */
export function buildProjectSuggestRequest(args: {
  jtbds: JtbdSummary[]
  org: Org
  goal: string
  existingTasks: { jtbd_id: string | null; title: string }[]
}): { system: string; messages: Anthropic.MessageParam[] } {
  return {
    system: PROJECT_SUGGEST_SYSTEM,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text' as const,
            text: serializeJobCatalog(args.jtbds),
            cache_control: { type: 'ephemeral' as const },
          },
          { type: 'text' as const, text: serializeOrg(args.org) },
          { type: 'text' as const, text: serializeTask(args.goal, args.existingTasks) },
        ],
      },
    ],
  }
}

export type SuggestedTask = { jtbd_id: string; title: string; rationale: string }

/**
 * Turn raw model output into storable tasks.
 *
 * `allowedIds` maps every job id that was actually injected to its title. An id
 * outside that map is dropped — the model does not get to invent a card, and
 * the title is taken from our catalog rather than from the model, which is what
 * makes a stored task title trustworthy.
 *
 * Never throws: malformed output degrades to an empty list.
 */
export function validateSuggestions(
  raw: unknown,
  allowedIds: Map<string, string>,
  excludeIds: Set<string>,
): SuggestedTask[] {
  if (!raw || typeof raw !== 'object') return []
  const tasks = (raw as { tasks?: unknown }).tasks
  if (!Array.isArray(tasks)) return []

  const seen = new Set<string>()
  const out: SuggestedTask[] = []

  for (const entry of tasks) {
    if (!entry || typeof entry !== 'object') continue
    const { jtbd_id, rationale } = entry as { jtbd_id?: unknown; rationale?: unknown }
    if (typeof jtbd_id !== 'string') continue

    const title = allowedIds.get(jtbd_id)
    if (!title) continue
    if (excludeIds.has(jtbd_id) || seen.has(jtbd_id)) continue

    seen.add(jtbd_id)
    out.push({
      jtbd_id,
      title,
      rationale: typeof rationale === 'string' ? rationale : '',
    })
  }

  return out
}
```

- [ ] **Step 7: Run the test to verify it passes**

Run: `npx vitest run lib/prompts/__tests__/project-suggest.test.ts`
Expected: PASS, 12 tests.

- [ ] **Step 8: Full verification**

Run: `npm test`, `npx tsc --noEmit 2>&1 | grep -v '^\.next/'`, `npm run build`.

- [ ] **Step 9: Commit**

```bash
git add lib/prompts/project-suggest.ts lib/prompts/__tests__/project-suggest.test.ts lib/prompts/model.ts lib/prompts/schemas.ts lib/anthropic.ts
git commit -m "feat: add the project suggestion prompt and its validation"
```

---

### Task 3: Retrieval and server actions

**Files:**
- Create: `lib/retrieval/projects.ts`, `app/(app)/projects/actions.ts`
- Test: `lib/retrieval/__tests__/projects.test.ts`

**Interfaces:**
- Consumes: `Project`, `ProjectTask`, `ProjectTaskView` from `lib/projects/types.ts`; `buildProjectSuggestRequest`, `validateSuggestions`, `SuggestedTask` from `lib/prompts/project-suggest.ts`; `projectSuggestRequestParams` and `getAnthropicClient` from `lib/anthropic.ts`; `getJtbdList` from `lib/retrieval/jtbd.ts`; `submittedValues` from `lib/form-values.ts`
- Produces: `getProjects(db)`, `getProjectWithTasks(db, id)`, `nextSortOrder(tasks)`, `type ProjectWithTasks`; and the actions `createProject`, `completeTask`, `addTask`, `resuggest`, plus `type ActionState`

- [ ] **Step 1: Write the failing test for the pure helper**

Create `lib/retrieval/__tests__/projects.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { nextSortOrder } from '@/lib/retrieval/projects'

describe('nextSortOrder', () => {
  it('starts at 0 for an empty board', () => {
    expect(nextSortOrder([])).toBe(0)
  })

  it('returns one past the highest, not the count', () => {
    expect(nextSortOrder([{ sort_order: 0 }, { sort_order: 7 }])).toBe(8)
  })

  // Deleting a middle task must not cause the next insert to collide.
  it('is unaffected by gaps', () => {
    expect(nextSortOrder([{ sort_order: 0 }, { sort_order: 99 }])).toBe(100)
  })

  it('tolerates a negative sort_order without going backwards', () => {
    expect(nextSortOrder([{ sort_order: -5 }])).toBe(0)
  })
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run lib/retrieval/__tests__/projects.test.ts`
Expected: FAIL — cannot resolve `@/lib/retrieval/projects`.

- [ ] **Step 3: Write the retrieval module**

Create `lib/retrieval/projects.ts`:

```ts
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Project, ProjectTaskView } from '@/lib/projects/types'

export type ProjectWithTasks = { project: Project; tasks: ProjectTaskView[] }

/** One past the highest existing order, never lower than 0. Using the count
 *  instead would collide whenever a task has been deleted. */
export function nextSortOrder(tasks: { sort_order: number }[]): number {
  return tasks.reduce((max, t) => Math.max(max, t.sort_order + 1), 0)
}

const TASK_SELECT = `
  id, project_id, title, jtbd_id, rationale, status, source,
  sort_order, completed_at, created_at,
  jtbd ( slug )
`

function mapTask(row: Record<string, unknown>): ProjectTaskView {
  const jtbd = row.jtbd as { slug?: string } | null
  return {
    id: row.id as string,
    project_id: row.project_id as string,
    title: row.title as string,
    jtbd_id: (row.jtbd_id as string | null) ?? null,
    rationale: (row.rationale as string | null) ?? null,
    status: row.status as ProjectTaskView['status'],
    source: row.source as ProjectTaskView['source'],
    sort_order: row.sort_order as number,
    completed_at: (row.completed_at as string | null) ?? null,
    created_at: row.created_at as string,
    jtbd_slug: jtbd?.slug ?? null,
  }
}

/** All projects for this org, active first. RLS scopes them. Throws. */
export async function getProjects(db: SupabaseClient): Promise<ProjectWithTasks[]> {
  const { data: projects, error } = await db
    .from('projects')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) throw new Error(`getProjects: ${error.message}`)
  if (!projects?.length) return []

  const { data: tasks, error: tErr } = await db
    .from('project_tasks')
    .select(TASK_SELECT)
    .in('project_id', projects.map((p) => p.id as string))
    .order('sort_order')
  if (tErr) throw new Error(`getProjects: ${tErr.message}`)

  const byProject = new Map<string, ProjectTaskView[]>()
  for (const row of tasks ?? []) {
    const t = mapTask(row as Record<string, unknown>)
    byProject.set(t.project_id, [...(byProject.get(t.project_id) ?? []), t])
  }

  return (projects as unknown as Project[]).map((project) => ({
    project,
    tasks: byProject.get(project.id) ?? [],
  }))
}

/** One project and its tasks, or null when the id does not resolve under RLS —
 *  another org's project is indistinguishable from one that does not exist,
 *  which is the correct thing to leak. Throws on a query error. */
export async function getProjectWithTasks(
  db: SupabaseClient,
  id: string,
): Promise<ProjectWithTasks | null> {
  const { data: project, error } = await db
    .from('projects').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(`getProjectWithTasks: ${error.message}`)
  if (!project) return null

  const { data: tasks, error: tErr } = await db
    .from('project_tasks')
    .select(TASK_SELECT)
    .eq('project_id', id)
    .order('sort_order')
  if (tErr) throw new Error(`getProjectWithTasks: ${tErr.message}`)

  return {
    project: project as unknown as Project,
    tasks: (tasks ?? []).map((r) => mapTask(r as Record<string, unknown>)),
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run lib/retrieval/__tests__/projects.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 5: Write the server actions**

Create `app/(app)/projects/actions.ts`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { getJtbdList } from '@/lib/retrieval/jtbd'
import { getProjectWithTasks, nextSortOrder } from '@/lib/retrieval/projects'
import {
  buildProjectSuggestRequest,
  validateSuggestions,
  type SuggestedTask,
} from '@/lib/prompts/project-suggest'
import { getAnthropicClient, projectSuggestRequestParams } from '@/lib/anthropic'
import { submittedValues, type FormValues } from '@/lib/form-values'
import type { Org } from '@/lib/types'

export type ActionState = {
  error?: string
  fieldErrors?: Record<string, string>
  ok?: string
  /** Echoed on every failure path so a typed goal survives an error. Never on
   *  success — see lib/form-values.ts. */
  values?: FormValues
}

const EXPIRED: ActionState = { error: 'Your session expired. Sign in and try again.' }

/**
 * Ask the model which jobs serve this goal, and return storable tasks.
 *
 * Never throws — a failed suggestion must not lose a project the founder just
 * created. An empty list is a valid outcome: the project exists and they can
 * add their own tasks or re-suggest.
 */
async function suggestTasks(args: {
  supabase: Awaited<ReturnType<typeof createServerClient>>
  org: Org
  goal: string
  existingTasks: { jtbd_id: string | null; title: string }[]
}): Promise<SuggestedTask[]> {
  try {
    const jtbds = await getJtbdList(args.supabase)
    if (!jtbds.length) return []

    // The allowlist: only ids we actually injected can come back.
    const allowed = new Map(jtbds.map((j) => [j.id, j.title]))
    const exclude = new Set(
      args.existingTasks.map((t) => t.jtbd_id).filter((id): id is string => Boolean(id)),
    )

    const { system, messages } = buildProjectSuggestRequest({
      jtbds,
      org: args.org,
      goal: args.goal,
      existingTasks: args.existingTasks,
    })

    const res = await getAnthropicClient().messages.create(
      projectSuggestRequestParams({ system, messages }),
    )

    const block = res.content.find((b) => b.type === 'text')
    if (!block || block.type !== 'text') return []
    let parsed: unknown
    try {
      parsed = JSON.parse(block.text)
    } catch {
      return []
    }
    return validateSuggestions(parsed, allowed, exclude)
  } catch {
    return []
  }
}

async function loadOrg(supabase: Awaited<ReturnType<typeof createServerClient>>) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: profile } = await supabase
    .from('profiles').select('org_id').eq('id', user.id).maybeSingle()
  if (!profile) return null
  const { data: org } = await supabase
    .from('orgs').select('*').eq('id', profile.org_id).maybeSingle()
  if (!org) return null
  return { user, org: org as unknown as Org }
}

export async function createProject(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = submittedValues(formData)
  const goal = String(formData.get('goal') ?? '').trim()
  const targetDate = String(formData.get('target_date') ?? '').trim()

  if (!goal) {
    return { error: 'Some fields need attention.', fieldErrors: { goal: 'Describe what you are trying to achieve.' }, values }
  }

  let projectId: string
  try {
    const supabase = await createServerClient()
    const ctx = await loadOrg(supabase)
    if (!ctx) return { ...EXPIRED, values }

    const { data: created, error } = await supabase
      .from('projects')
      .insert({
        org_id: ctx.org.id,
        goal,
        target_date: targetDate || null,
        created_by: ctx.user.id,
      })
      .select('id')
      .single()
    if (error || !created) return { error: 'Could not create your project. Try again.', values }
    projectId = created.id as string

    const suggested = await suggestTasks({ supabase, org: ctx.org, goal, existingTasks: [] })
    if (suggested.length) {
      const { error: tErr } = await supabase.from('project_tasks').insert(
        suggested.map((s, i) => ({
          project_id: projectId,
          title: s.title,
          jtbd_id: s.jtbd_id,
          rationale: s.rationale,
          source: 'suggested' as const,
          sort_order: i,
        })),
      )
      // The project is real either way, so a failed task insert is not worth
      // discarding the founder's goal over — they land on an empty board.
      if (tErr) projectId = created.id as string
    }
  } catch {
    return { error: 'Something went wrong creating your project. Try again.', values }
  }

  revalidatePath('/projects', 'layout')
  // Outside the try/catch: redirect() works by throwing NEXT_REDIRECT, and
  // catching it would swallow the navigation and strand the founder on the form.
  redirect(`/projects/${projectId}`)
}

export async function completeTask(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const taskId = String(formData.get('task_id') ?? '').trim()
  const projectId = String(formData.get('project_id') ?? '').trim()
  if (!taskId || !projectId) return { error: 'Missing task. Reload the page.' }

  try {
    const supabase = await createServerClient()
    const ctx = await loadOrg(supabase)
    if (!ctx) return EXPIRED

    const { data: done, error } = await supabase
      .from('project_tasks')
      .update({ status: 'done', completed_at: new Date().toISOString() })
      .eq('id', taskId)
      .eq('project_id', projectId)
      .select('id')
    if (error) return { error: 'Could not update that task. Try again.' }
    if (!done?.length) return { error: 'That task is no longer there. Reload the page.' }

    // Reconsider what is next, now that something has actually moved.
    const current = await getProjectWithTasks(supabase, projectId)
    if (current) {
      const suggested = await suggestTasks({
        supabase,
        org: ctx.org,
        goal: current.project.goal,
        existingTasks: current.tasks.map((t) => ({ jtbd_id: t.jtbd_id, title: t.title })),
      })
      if (suggested.length) {
        const base = nextSortOrder(current.tasks)
        await supabase.from('project_tasks').insert(
          suggested.map((s, i) => ({
            project_id: projectId,
            title: s.title,
            jtbd_id: s.jtbd_id,
            rationale: s.rationale,
            source: 'suggested' as const,
            sort_order: base + i,
          })),
        )
      }
    }
  } catch {
    return { error: 'Something went wrong. Try again.' }
  }

  revalidatePath(`/projects/${projectId}`, 'layout')
  return { ok: 'Marked done.' }
}

export async function addTask(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const values = submittedValues(formData)
  const projectId = String(formData.get('project_id') ?? '').trim()
  const title = String(formData.get('title') ?? '').trim()
  if (!projectId) return { error: 'Missing project. Reload the page.', values }
  if (!title) {
    return { error: 'Some fields need attention.', fieldErrors: { title: 'Give the task a name.' }, values }
  }

  try {
    const supabase = await createServerClient()
    const current = await getProjectWithTasks(supabase, projectId)
    if (!current) return { error: 'That project is no longer there.', values }

    const { error } = await supabase.from('project_tasks').insert({
      project_id: projectId,
      title,
      source: 'user' as const,
      sort_order: nextSortOrder(current.tasks),
    })
    if (error) return { error: 'Could not add that task. Try again.', values }
  } catch {
    return { error: 'Something went wrong. Try again.', values }
  }

  revalidatePath(`/projects/${projectId}`, 'layout')
  return { ok: 'Added.' }
}

export async function resuggest(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const projectId = String(formData.get('project_id') ?? '').trim()
  if (!projectId) return { error: 'Missing project. Reload the page.' }

  let added = 0
  try {
    const supabase = await createServerClient()
    const ctx = await loadOrg(supabase)
    if (!ctx) return EXPIRED

    const current = await getProjectWithTasks(supabase, projectId)
    if (!current) return { error: 'That project is no longer there.' }

    const suggested = await suggestTasks({
      supabase,
      org: ctx.org,
      goal: current.project.goal,
      existingTasks: current.tasks.map((t) => ({ jtbd_id: t.jtbd_id, title: t.title })),
    })
    if (suggested.length) {
      const base = nextSortOrder(current.tasks)
      const { error } = await supabase.from('project_tasks').insert(
        suggested.map((s, i) => ({
          project_id: projectId,
          title: s.title,
          jtbd_id: s.jtbd_id,
          rationale: s.rationale,
          source: 'suggested' as const,
          sort_order: base + i,
        })),
      )
      if (error) return { error: 'Could not add the suggestions. Try again.' }
      added = suggested.length
    }
  } catch {
    return { error: 'Something went wrong. Try again.' }
  }

  revalidatePath(`/projects/${projectId}`, 'layout')
  return {
    ok: added ? `Added ${added} suggestion${added === 1 ? '' : 's'}.` : 'Nothing new to suggest right now.',
  }
}
```

- [ ] **Step 6: Verify**

Run: `npm test`, `npx tsc --noEmit 2>&1 | grep -v '^\.next/'`, `npm run build`.
The database tables do not exist yet, so no live check is possible. State that plainly in your report rather than implying the actions were exercised.

- [ ] **Step 7: Commit**

```bash
git add lib/retrieval/projects.ts lib/retrieval/__tests__/projects.test.ts "app/(app)/projects/actions.ts"
git commit -m "feat: add projects retrieval and server actions"
```

---

### Task 4: The projects screens

**Files:**
- Create: `app/(app)/projects/page.tsx`, `app/(app)/projects/new/page.tsx`, `app/(app)/projects/[id]/page.tsx`, `components/ProjectForm.tsx`, `components/ProjectBoard.tsx`

**Interfaces:**
- Consumes: `createProject`, `completeTask`, `addTask`, `resuggest`, `ActionState` from `app/(app)/projects/actions.ts`; `getProjects`, `getProjectWithTasks`, `ProjectWithTasks` from `lib/retrieval/projects.ts`; `Field`, `CONTROL`, `SuccessBanner` from `components/PlaybookForm.tsx`; `defaultValueOf` from `lib/form-values.ts`
- Produces: `/projects`, `/projects/new`, `/projects/[id]`

- [ ] **Step 1: Write the create form**

Create `components/ProjectForm.tsx`:

```tsx
'use client'

import { useActionState } from 'react'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { createProject, type ActionState } from '@/app/(app)/projects/actions'
import { CONTROL, Field } from '@/components/PlaybookForm'
import { defaultValueOf } from '@/lib/form-values'

export function ProjectForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(createProject, {})
  const router = useRouter()
  const dv = (name: string) => defaultValueOf(state.values, name)

  // createProject returns the new project's id in `ok` on success.
  useEffect(() => {
    if (state.ok && !state.error) router.push(`/projects/${state.ok}`)
  }, [state.ok, state.error, router])

  return (
    <form action={action} className="flex flex-col gap-5">
      <Field
        name="goal"
        label="What are you trying to achieve?"
        help="In your own words, with the number and the deadline if you have them. For example: get to 1000 developer users by the end of August."
        error={state.fieldErrors?.goal}
      >
        <textarea
          id="goal"
          name="goal"
          rows={3}
          required
          defaultValue={dv('goal')}
          className={CONTROL}
        />
      </Field>

      <Field name="target_date" label="Target date (optional)">
        <input
          id="target_date"
          name="target_date"
          type="date"
          defaultValue={dv('target_date')}
          className={CONTROL}
        />
      </Field>

      {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}

      <button
        type="submit"
        disabled={pending}
        className="rounded p-3 font-medium text-white disabled:opacity-50"
        style={{ background: 'var(--navy)' }}
      >
        {pending ? 'Working out where to start…' : 'Create the project'}
      </button>
    </form>
  )
}
```

- [ ] **Step 2: Write the board**

Create `components/ProjectBoard.tsx`:

```tsx
'use client'

import { useActionState } from 'react'
import Link from 'next/link'
import { addTask, completeTask, resuggest, type ActionState } from '@/app/(app)/projects/actions'
import { CONTROL } from '@/components/PlaybookForm'
import type { ProjectTaskView } from '@/lib/projects/types'

function TaskRow({ task, projectId }: { task: ProjectTaskView; projectId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(completeTask, {})
  const done = task.status === 'done'

  return (
    <li
      className="flex items-start gap-3 rounded-lg border border-[var(--border)] p-4"
      style={{ background: 'var(--surface)' }}
    >
      <form action={action} className="pt-0.5">
        <input type="hidden" name="task_id" value={task.id} />
        <input type="hidden" name="project_id" value={projectId} />
        <button
          type="submit"
          disabled={pending || done}
          aria-label={done ? 'Completed' : `Mark "${task.title}" done`}
          className="flex h-5 w-5 items-center justify-center rounded border border-[var(--border)] text-xs disabled:opacity-60"
          style={done ? { background: 'var(--mint)' } : undefined}
        >
          {done ? '✓' : ''}
        </button>
      </form>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          {task.jtbd_slug ? (
            <Link href={`/library/${task.jtbd_slug}`} className="font-medium underline">
              {task.title}
            </Link>
          ) : (
            <span className="font-medium">{task.title}</span>
          )}
          {task.source === 'suggested' && (
            <span className="font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
              suggested
            </span>
          )}
        </div>
        {task.rationale && (
          <p className="mt-1 text-sm text-[var(--ink-muted)]">{task.rationale}</p>
        )}
        {state.error && <p role="alert" className="mt-1 text-sm text-red-600">{state.error}</p>}
      </div>
    </li>
  )
}

function AddTask({ projectId }: { projectId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(addTask, {})
  return (
    <form action={action} className="mt-4 flex gap-2">
      <input type="hidden" name="project_id" value={projectId} />
      <input
        name="title"
        placeholder="Add your own step…"
        aria-label="Add your own step"
        className={`flex-1 ${CONTROL}`}
      />
      <button
        type="submit"
        disabled={pending}
        className="rounded px-4 text-sm font-medium text-white disabled:opacity-50"
        style={{ background: 'var(--navy)' }}
      >
        Add
      </button>
      {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
    </form>
  )
}

function Resuggest({ projectId }: { projectId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(resuggest, {})
  return (
    <form action={action} className="mt-6">
      <input type="hidden" name="project_id" value={projectId} />
      <button type="submit" disabled={pending} className="text-sm underline disabled:opacity-50">
        {pending ? 'Thinking…' : 'Suggest what else would help →'}
      </button>
      {state.ok && <p className="mt-2 text-sm text-[var(--ink-muted)]">{state.ok}</p>}
      {state.error && <p role="alert" className="mt-2 text-sm text-red-600">{state.error}</p>}
    </form>
  )
}

export function ProjectBoard({
  projectId,
  tasks,
}: {
  projectId: string
  tasks: ProjectTaskView[]
}) {
  const open = tasks.filter((t) => t.status !== 'done')
  const done = tasks.filter((t) => t.status === 'done')

  return (
    <div>
      {tasks.length === 0 && (
        <p className="text-[var(--ink-muted)]">
          Nothing here yet. Add a step, or ask for suggestions below.
        </p>
      )}

      <ul className="flex flex-col gap-3">
        {open.map((t) => (
          <TaskRow key={t.id} task={t} projectId={projectId} />
        ))}
      </ul>

      <AddTask projectId={projectId} />

      {done.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
            Done ({done.length})
          </h2>
          <ul className="flex flex-col gap-3 opacity-60">
            {done.map((t) => (
              <TaskRow key={t.id} task={t} projectId={projectId} />
            ))}
          </ul>
        </section>
      )}

      <Resuggest projectId={projectId} />
    </div>
  )
}
```

- [ ] **Step 3: Write the three pages**

Create `app/(app)/projects/new/page.tsx`:

```tsx
import Link from 'next/link'
import { ProjectForm } from '@/components/ProjectForm'

export default function NewProjectPage() {
  return (
    <main className="mx-auto max-w-2xl p-8">
      <header className="mb-8">
        <h1 className="text-5xl font-semibold">New project</h1>
        <p className="mt-3 text-[var(--ink-muted)]">
          Say what you are going after. We will suggest the jobs from the library that
          serve it, and you can add your own.
        </p>
      </header>
      <ProjectForm />
      <Link href="/projects" className="mt-6 inline-block text-sm underline">
        ← All projects
      </Link>
    </main>
  )
}
```

Create `app/(app)/projects/page.tsx`:

```tsx
import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { getProjects, type ProjectWithTasks } from '@/lib/retrieval/projects'

export default async function ProjectsPage() {
  const supabase = await createServerClient()

  let projects: ProjectWithTasks[]
  try {
    projects = await getProjects(supabase)
  } catch {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <p className="text-[var(--ink-muted)]">Could not load your projects right now.</p>
      </main>
    )
  }

  const active = projects.filter((p) => p.project.status === 'active')
  const rest = projects.filter((p) => p.project.status !== 'active')

  return (
    <main className="mx-auto max-w-3xl p-8">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-5xl font-semibold">Projects</h1>
          <p className="mt-3 text-[var(--ink-muted)]">
            What you are working on, and what the hive suggests you do next.
          </p>
        </div>
        <Link href="/projects/new" className="text-sm underline">New project →</Link>
      </header>

      {projects.length === 0 && (
        <p className="text-[var(--ink-muted)]">
          No projects yet. Start one from a goal and we will suggest where to begin.
        </p>
      )}

      <ul className="flex flex-col gap-3">
        {[...active, ...rest].map(({ project, tasks }) => {
          const done = tasks.filter((t) => t.status === 'done').length
          return (
            <li key={project.id}>
              <Link
                href={`/projects/${project.id}`}
                className="block rounded-lg border border-[var(--border)] p-4 hover:bg-[var(--surface-muted)]"
              >
                <span className="block font-medium">{project.goal}</span>
                <span className="mt-1 block font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
                  {done}/{tasks.length} done
                  {project.target_date ? ` · by ${project.target_date}` : ''}
                  {project.status !== 'active' ? ` · ${project.status}` : ''}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </main>
  )
}
```

Create `app/(app)/projects/[id]/page.tsx`:

```tsx
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { getProjectWithTasks, type ProjectWithTasks } from '@/lib/retrieval/projects'
import { ProjectBoard } from '@/components/ProjectBoard'

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createServerClient()

  let data: ProjectWithTasks | null
  try {
    data = await getProjectWithTasks(supabase, id)
  } catch {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <p className="text-[var(--ink-muted)]">Could not load this project right now.</p>
      </main>
    )
  }
  if (!data) notFound()

  const { project, tasks } = data

  return (
    <main className="mx-auto max-w-3xl p-8">
      <header className="mb-8">
        <h1 className="text-4xl font-semibold">{project.goal}</h1>
        {project.target_date && (
          <p className="mt-2 font-[family-name:var(--font-space-mono)] text-sm text-[var(--ink-muted)]">
            by {project.target_date}
          </p>
        )}
      </header>

      <ProjectBoard projectId={project.id} tasks={tasks} />

      <Link href="/projects" className="mt-8 inline-block text-sm underline">
        ← All projects
      </Link>
    </main>
  )
}
```

- [ ] **Step 4: Verify**

Run: `npm test`, `npx tsc --noEmit 2>&1 | grep -v '^\.next/'`, `npm run build` showing `/projects`, `/projects/new`, `/projects/[id]`.
The tables do not exist yet, so the screens cannot be exercised against real data. Say so plainly.

- [ ] **Step 5: Commit**

```bash
git add "app/(app)/projects" components/ProjectForm.tsx components/ProjectBoard.tsx
git commit -m "feat: add the projects screens"
```

---

### Task 5: Sidebar section and the dashboard on-ramp

**Files:**
- Modify: `lib/retrieval/shell.ts`, `components/Sidebar.tsx`, `app/(app)/layout.tsx`, `components/SuggestionCards.tsx`
- Test: `lib/retrieval/__tests__/shell.test.ts` (extend)

**Interfaces:**
- Consumes: `getProjects` from `lib/retrieval/projects.ts`
- Produces: `ShellNav` gains `projects: ProjectSummary[]`; `type ProjectSummary = { id: string; goal: string }`

- [ ] **Step 1: Extend the shell nav data**

In `lib/retrieval/shell.ts`:

- Add `export type ProjectSummary = { id: string; goal: string }`.
- Add `projects: ProjectSummary[]` to `ShellNav`.
- Add a fetch of active projects, capped like chats:

```ts
/** How many active projects the sidebar lists. */
const PROJECT_LIMIT = 8

async function getActiveProjects(db: SupabaseClient): Promise<ProjectSummary[]> {
  const { data, error } = await db
    .from('projects')
    .select('id, goal')
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(PROJECT_LIMIT)
  if (error) throw new Error(`getActiveProjects: ${error.message}`)
  return (data ?? []).map((r) => ({ id: r.id as string, goal: r.goal as string }))
}
```

- Include it in `getShellNav`'s `Promise.all` and in the returned object.

**The layout's fallback object must gain `projects: []`** or `tsc` will fail — `app/(app)/layout.tsx` declares the reduced-sidebar default inline.

- [ ] **Step 2: Render the section**

In `components/Sidebar.tsx`, inside the Work group **above** the Chats entry:

```tsx
        <NavLink
          href="/projects"
          label="Projects"
          count={nav.projects.length}
          active={on('/projects')}
        />
        {nav.projects.map((p) => (
          <NavLink
            key={p.id}
            href={`/projects/${p.id}`}
            label={p.goal}
            active={pathname === `/projects/${p.id}`}
            indent
          />
        ))}
```

`NavLink` already truncates with `truncate`, so a long goal will not break the layout.

- [ ] **Step 3: Add the dashboard on-ramp**

In `components/SuggestionCards.tsx`, each suggestion currently renders a link to its job. Add a second link beside it that starts a project pre-filled from that suggestion:

```tsx
<Link
  href={`/projects/new?goal=${encodeURIComponent(`${titleBySlug[s.jtbd_slug] ?? s.jtbd_slug}: ${s.reason}`)}`}
  className="text-sm underline"
>
  Start a project →
</Link>
```

Then in `components/ProjectForm.tsx`, read that prefill so it lands in the textarea. Add at the top of the component:

```tsx
  const searchParams = useSearchParams()
  const prefill = searchParams.get('goal') ?? ''
```

and change the goal textarea's default to `defaultValue={dv('goal') || prefill}`, importing `useSearchParams` from `next/navigation`. A failed submit still echoes the user's own edit back, because `dv('goal')` takes precedence.

**`useSearchParams` requires a Suspense boundary** in an app-router client component or the build fails with a prerender error. Wrap `<ProjectForm />` in `app/(app)/projects/new/page.tsx` with `<Suspense fallback={null}>` from `react`.

- [ ] **Step 4: Confirm the degraded sidebar still compiles**

No new unit test here. `getActiveProjects` is a query with no branching logic, and the one real risk — the layout's inline reduced-sidebar fallback not gaining `projects: []` when `ShellNav` does — is caught by `tsc`, not by a test. Adding a test that re-asserts `groupBandCounts` would restate existing coverage without guarding anything.

Instead, confirm by hand that `app/(app)/layout.tsx`'s fallback literal lists every field of `ShellNav`, and that `npx tsc --noEmit` fails if you temporarily delete one. Report what you saw.

- [ ] **Step 5: Verify**

Run: `npm test`, `npx tsc --noEmit 2>&1 | grep -v '^\.next/'`, `npm run build`.
Expected: all clean, `/projects`, `/projects/new`, `/projects/[id]` in the route list.

- [ ] **Step 6: Commit**

```bash
git add lib/retrieval/shell.ts lib/retrieval/__tests__/shell.test.ts components/Sidebar.tsx components/SuggestionCards.tsx components/ProjectForm.tsx "app/(app)/layout.tsx" "app/(app)/projects/new/page.tsx"
git commit -m "feat: surface projects in the sidebar and start one from a suggestion"
```

---

## Owner verification

**Run the migration first** — `supabase/migrations/2026-08-05-projects.sql`. Nothing below works until it exists, and nothing above was verified against live data.

1. Create a project with a real goal. Suggested jobs appear, each with a rationale that references your company rather than restating the job.
2. Every suggested job is a real library card and opens to it.
3. Mark one done. It moves to Done, and the board reconsiders what is next.
4. Add your own task. It appears without a rationale and is marked as yours, not suggested.
5. "Suggest what else would help" adds something new, or says there is nothing new — never a duplicate of what is already there.
6. The sidebar lists active projects and the count matches.
7. A dashboard suggestion's "Start a project" pre-fills the goal.
8. A co-founder in the same workspace sees the same projects; nobody outside it does.

## Deferred from Phase 3a

Carried forward, not addressed here: the chats list orders by `created_at` rather than last activity (needs an `updated_at` column), the `localeCompare` tiebreak test, the parent+child sidebar highlight, the chats-row `hover:` class, the unlogged catch in `chats/[id]/page.tsx`, the unfiltered `jtbd ( slug )` embed, and the narrow-viewport drawer overlay.
