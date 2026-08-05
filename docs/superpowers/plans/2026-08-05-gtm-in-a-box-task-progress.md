# GTM-in-a-Box Task Progress Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop suggested tasks duplicating, make a task deletable, and give each task a running progress log so a founder can record what they are actually doing and iterate on it.

**Architecture:** A partial unique index closes the duplicate race at the database level, where it can actually be closed; suggestion inserts become conflict-ignoring so a partly-overlapping batch still lands its new rows. A new append-only `task_updates` table holds the log, RLS-scoped through `project_tasks → projects → org`. The already-declared `active` task status becomes real.

**Tech Stack:** Next.js 16 (App Router), React 19, Tailwind 4, Supabase (Postgres + RLS), Vitest.

Implements `docs/superpowers/specs/2026-08-05-gtm-in-a-box-task-progress-design.md`.

## Global Constraints

- **No new dependencies.**
- **A migration ships in `supabase/migrations/` and is mirrored into `supabase/schema.sql`. DO NOT APPLY IT** — there is no DDL access from here; the owner runs it by hand. Migrations are not re-runnable.
- **The migration deletes rows.** It is the highest-stakes statement in this plan. It must keep the earliest row of each `(project_id, jtbd_id)` group and touch nothing else — no user-added tasks (`jtbd_id is null`), no non-duplicated rows, nothing in any other table.
- **Brand CSS variables only, no hardcoded hex.** Available: `--navy`, `--surface`, `--surface-subtle`, `--surface-muted`, `--border`, `--ink`, `--ink-muted`, `--persimmon`, `--golden`, `--biloba`, `--mint`, `--salmon`, `--gap`, `--font-space-mono`.
- **Every server action returns an `ActionState` and never throws.** `ActionState` is imported from `@/app/(app)/contribute/actions` — it is one shared type, do not declare another.
- Failure paths echo the submission via `submittedValues` from `lib/form-values.ts`, and inputs read it back with `defaultValueOf`. React 19 resets uncontrolled inputs on every submit; this project has fixed that defect three times and will not ship it a fourth.
- **`redirect()` and `notFound()` must never sit inside a try/catch** — they work by throwing.
- Every other throwing helper is called inside try/catch.
- **Vitest is `environment: 'node'` and collects only `**/__tests__/**/*.test.ts`.** No jsdom, no component-testing library. Test pure logic; verify components with `npm run build`. Do not add a component test framework.
- **This is not the visual redesign.** Match the existing look; a separate design pass is planned.
- Verification for every task: `npm test`, `npx tsc --noEmit 2>&1 | grep -v '^\.next/'` (must be empty), `npm run build`.
- **Do not start or kill a dev server on :3000** — the owner uses it.

---

### Task 1: Migration and types

**Files:**
- Create: `supabase/migrations/2026-08-06-task-progress.sql`
- Modify: `supabase/schema.sql`, `lib/projects/types.ts`

**Interfaces:**
- Produces: the `task_updates` table; the partial unique index `project_tasks_unique_job`; `type TaskUpdate` in `lib/projects/types.ts`

- [ ] **Step 1: Write the migration**

Create `supabase/migrations/2026-08-06-task-progress.sql`:

```sql
-- 1. Remove existing duplicate suggested tasks, keeping the earliest of each
--    (project_id, jtbd_id) group. Tie-broken by id so the result is
--    deterministic even if two rows share a created_at to the microsecond.
--
--    Scoped to jtbd_id is not null: a founder's own tasks carry a null
--    jtbd_id and several with the same title are legitimate.
delete from project_tasks t
using project_tasks earlier
where t.jtbd_id is not null
  and earlier.project_id = t.project_id
  and earlier.jtbd_id    = t.jtbd_id
  and (earlier.created_at, earlier.id) < (t.created_at, t.id);

-- 2. Close the race for good. suggestTasks reads the board to build its
--    exclude set, then makes a model call, then inserts — so the
--    read-to-write window is the length of that call, ten to twenty seconds.
--    Two completions a minute apart collide. Application-level checks narrow
--    the window; only the database closes it.
create unique index project_tasks_unique_job
  on project_tasks (project_id, jtbd_id)
  where jtbd_id is not null;

-- 3. An append-only progress log. Entries are never edited or overwritten —
--    the history is the point.
create table task_updates (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references project_tasks(id) on delete cascade,
  body       text not null,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index task_updates_task_idx on task_updates (task_id, created_at);

alter table task_updates enable row level security;

create policy own_task_updates on task_updates for all to authenticated
  using (task_id in (
    select t.id from project_tasks t
    join projects p on p.id = t.project_id
    where p.org_id = current_org_id()
  ))
  with check (task_id in (
    select t.id from project_tasks t
    join projects p on p.id = t.project_id
    where p.org_id = current_org_id()
  ));
```

- [ ] **Step 2: Mirror into schema.sql**

Add the `task_updates` table and its index after `project_tasks`, the `enable row level security` line beside the others, the policy beside `own_project_tasks`, and the unique index immediately after the `project_tasks` table definition. Do **not** copy the `delete` statement — `schema.sql` describes a fresh database, which has no duplicates to clean.

- [ ] **Step 3: Add the type**

Append to `lib/projects/types.ts`:

```ts
/** One entry in a task's progress log. Append-only — never edited. */
export type TaskUpdate = {
  id: string
  task_id: string
  body: string
  created_by: string | null
  created_at: string
}

/** A task, its linked job's slug, and its progress log oldest-first. */
export type ProjectTaskDetail = ProjectTaskView & { updates: TaskUpdate[] }
```

- [ ] **Step 4: Verify**

Run: `npm test`, `npx tsc --noEmit 2>&1 | grep -v '^\.next/'`.
**Do not apply the migration.** Say so explicitly in your report.

**Also do this, and report the numbers.** The migration deletes rows, so the owner should know exactly what it will remove before running it. There is no raw-SQL access from here — only PostgREST — so compute it in a throwaway script that reads and writes nothing:

```ts
import { config } from 'dotenv'
config({ path: '.env.local' })
import { createClient } from '@supabase/supabase-js'

async function main() {
  const db = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )
  const { data, error } = await db
    .from('project_tasks')
    .select('id, project_id, jtbd_id, created_at')
    .not('jtbd_id', 'is', null)
    .order('created_at', { ascending: true })
  if (error) throw new Error(error.message)

  // Same rule the migration applies: keep the earliest of each group,
  // tie-broken by id.
  const seen = new Set<string>()
  const doomed: string[] = []
  for (const r of (data ?? []).slice().sort((a, b) =>
    a.created_at === b.created_at ? a.id.localeCompare(b.id) : a.created_at < b.created_at ? -1 : 1,
  )) {
    const key = `${r.project_id}|${r.jtbd_id}`
    if (seen.has(key)) doomed.push(r.id)
    else seen.add(key)
  }

  const { count: total } = await db
    .from('project_tasks').select('id', { count: 'exact', head: true })
  console.log(`total project_tasks: ${total}`)
  console.log(`rows with a jtbd_id: ${data?.length}`)
  console.log(`the delete would remove: ${doomed.length}`)
  console.log(`distinct (project_id, jtbd_id) groups kept: ${seen.size}`)
}
main()
```

Delete the script afterwards. Report all four numbers.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/2026-08-06-task-progress.sql supabase/schema.sql lib/projects/types.ts
git commit -m "feat: add task progress schema and the duplicate-task index"
```

---

### Task 2: Actions and retrieval

**Files:**
- Modify: `app/(app)/projects/actions.ts`, `lib/retrieval/projects.ts`
- Test: `lib/retrieval/__tests__/projects.test.ts` (extend)

**Interfaces:**
- Consumes: `TaskUpdate`, `ProjectTaskDetail` from `lib/projects/types.ts`
- Produces: actions `startTask`, `addUpdate`, `deleteTask`; `getProjectWithTasks` now returns tasks carrying their `updates`

- [ ] **Step 1: Make suggestion inserts conflict-ignoring**

In `app/(app)/projects/actions.ts`, `insertSuggestions` currently calls `.insert(...)`. Against the new unique index a batch containing one already-present job would be rejected **whole**, losing the genuinely new rows alongside it.

Change it to ignore conflicts. With supabase-js that is `.upsert(rows, { ignoreDuplicates: true })`, which asks PostgREST for `ON CONFLICT DO NOTHING`.

**Verify this empirically before trusting it** — a partial unique index does not support conflict-target inference the way a plain one does, so the no-target form is what has to be used. Write a throwaway script against the live database that:
1. inserts a suggested task for some project,
2. inserts a batch containing that same `(project_id, jtbd_id)` plus one new job,
3. confirms the call does **not** error and that exactly the one new row landed.

Clean up afterwards. Report exactly what you ran and what came back. If `ignoreDuplicates` turns out not to produce the behaviour above, say so and stop rather than guessing — report NEEDS_CONTEXT.

A conflict is expected and must not be reported as an error; **any other failure must still surface**. Keep returning the error message for non-conflict failures.

- [ ] **Step 2: Load updates with a project**

In `lib/retrieval/projects.ts`, extend `getProjectWithTasks` so each returned task carries its log. Fetch the updates in one query keyed on the task ids already loaded — do not query per task.

```ts
const { data: updateRows, error: uErr } = await db
  .from('task_updates')
  .select('id, task_id, body, created_by, created_at')
  .in('task_id', tasks.map((t) => t.id))
  .order('created_at', { ascending: true })
if (uErr) throw new Error(`getProjectWithTasks: ${uErr.message}`)
```

Group them by `task_id` and attach. A task with no updates gets `updates: []`, never undefined.

**The two retrieval functions now return different task shapes, so one type cannot serve both.** `getProjects` (the list page) does not need logs and must not pay for them. Split the type rather than widening it:

```ts
/** Projects with their tasks, no progress logs. Used by the list page, which
 *  renders only counts. */
export type ProjectWithTasks = { project: Project; tasks: ProjectTaskView[] }

/** One project with its tasks and each task's log. Used by the detail page. */
export type ProjectDetail = { project: Project; tasks: ProjectTaskDetail[] }
```

`getProjects` keeps returning `ProjectWithTasks[]`; `getProjectWithTasks` returns `ProjectDetail | null`. Update `app/(app)/projects/[id]/page.tsx`'s local type annotation to match — `tsc` will catch it if you miss it.

- [ ] **Step 2b: Write the failing test for the grouping**

Extract the grouping so it can be tested without a database. Add to `lib/retrieval/projects.ts`:

```ts
/** Attach each update to its task, oldest first. A task with no updates gets
 *  an empty array rather than undefined, so callers never branch on it. */
export function attachUpdates(
  tasks: ProjectTaskView[],
  updates: TaskUpdate[],
): ProjectTaskDetail[] {
  const byTask = new Map<string, TaskUpdate[]>()
  for (const u of updates) {
    byTask.set(u.task_id, [...(byTask.get(u.task_id) ?? []), u])
  }
  return tasks.map((t) => ({ ...t, updates: byTask.get(t.id) ?? [] }))
}
```

Append to `lib/retrieval/__tests__/projects.test.ts`:

```ts
import { attachUpdates } from '@/lib/retrieval/projects'
import type { ProjectTaskView, TaskUpdate } from '@/lib/projects/types'

function task(id: string): ProjectTaskView {
  return {
    id,
    project_id: 'p1',
    title: `task ${id}`,
    jtbd_id: null,
    rationale: null,
    status: 'todo',
    source: 'user',
    sort_order: 0,
    completed_at: null,
    created_at: '2026-08-05T00:00:00Z',
    jtbd_slug: null,
  }
}

function update(id: string, taskId: string, at: string): TaskUpdate {
  return { id, task_id: taskId, body: `body ${id}`, created_by: null, created_at: at }
}

describe('attachUpdates', () => {
  it('attaches each update to its own task', () => {
    const out = attachUpdates(
      [task('t1'), task('t2')],
      [update('u1', 't1', '2026-08-01T00:00:00Z'), update('u2', 't2', '2026-08-02T00:00:00Z')],
    )
    expect(out[0].updates.map((u) => u.id)).toEqual(['u1'])
    expect(out[1].updates.map((u) => u.id)).toEqual(['u2'])
  })

  // Callers render `updates` directly; undefined would crash the map.
  it('gives a task with no updates an empty array, not undefined', () => {
    const out = attachUpdates([task('t1')], [])
    expect(out[0].updates).toEqual([])
  })

  it('preserves the order it was given, oldest first', () => {
    const out = attachUpdates(
      [task('t1')],
      [update('u1', 't1', '2026-08-01T00:00:00Z'), update('u2', 't1', '2026-08-03T00:00:00Z')],
    )
    expect(out[0].updates.map((u) => u.id)).toEqual(['u1', 'u2'])
  })

  it('ignores an update whose task is not in the list', () => {
    const out = attachUpdates([task('t1')], [update('u9', 'gone', '2026-08-01T00:00:00Z')])
    expect(out[0].updates).toEqual([])
  })
})
```

Run `npx vitest run lib/retrieval/__tests__/projects.test.ts` before implementing and confirm it fails on the missing export.

- [ ] **Step 3: Add the three actions**

Append to `app/(app)/projects/actions.ts`. All three follow the established shape: read ids from the form, act through the RLS-scoped request client, return an `ActionState`, never throw, and `revalidatePath` the project.

```ts
/** Mark a task started. Deliberately does not trigger re-suggestion — the loop
 *  reconsiders on progress, and starting is intent rather than progress. */
export async function startTask(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const taskId = String(formData.get('task_id') ?? '').trim()
  const projectId = String(formData.get('project_id') ?? '').trim()
  if (!taskId || !projectId) return { error: 'Missing task. Reload the page.' }

  try {
    const supabase = await createServerClient()
    const { data, error } = await supabase
      .from('project_tasks')
      .update({ status: 'active' })
      .eq('id', taskId)
      .eq('project_id', projectId)
      .eq('status', 'todo')
      .select('id')
    if (error) return { error: 'Could not start that task. Try again.' }
    if (!data?.length) return { error: 'That task is no longer there. Reload the page.' }
  } catch {
    return { error: 'Something went wrong. Try again.' }
  }

  revalidatePath(`/projects/${projectId}`, 'layout')
  return { ok: 'Started.' }
}

/** Append an entry to a task's log. Append-only: nothing is ever edited. */
export async function addUpdate(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const values = submittedValues(formData)
  const taskId = String(formData.get('task_id') ?? '').trim()
  const projectId = String(formData.get('project_id') ?? '').trim()
  const body = String(formData.get('body') ?? '').trim()
  if (!taskId || !projectId) return { error: 'Missing task. Reload the page.', values }
  if (!body) {
    return { error: 'Some fields need attention.', fieldErrors: { body: 'Write what happened.' }, values }
  }

  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { ...EXPIRED, values }

    // RLS scopes task_updates through project_tasks -> projects -> org, so a
    // forged task_id from another org is rejected by the policy, not by us.
    const { error } = await supabase
      .from('task_updates')
      .insert({ task_id: taskId, body, created_by: user.id })
    if (error) return { error: 'Could not save that update. Try again.', values }
  } catch {
    return { error: 'Something went wrong. Try again.', values }
  }

  revalidatePath(`/projects/${projectId}`, 'layout')
  return { ok: 'Added.' }
}

/** Remove a task. Its updates cascade. This exists because a duplicate row was
 *  once unremovable from the UI, which turned a transient bug into permanent
 *  damage. */
export async function deleteTask(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const taskId = String(formData.get('task_id') ?? '').trim()
  const projectId = String(formData.get('project_id') ?? '').trim()
  if (!taskId || !projectId) return { error: 'Missing task. Reload the page.' }

  try {
    const supabase = await createServerClient()
    const { data, error } = await supabase
      .from('project_tasks')
      .delete()
      .eq('id', taskId)
      .eq('project_id', projectId)
      .select('id')
    if (error) return { error: 'Could not remove that task. Try again.' }
    // A delete that matched nothing returns success with zero rows under RLS,
    // so a zero-row result must not be reported as a removal.
    if (!data?.length) return { error: 'That task is no longer there. Reload the page.' }
  } catch {
    return { error: 'Something went wrong. Try again.' }
  }

  revalidatePath(`/projects/${projectId}`, 'layout')
  return { ok: 'Removed.' }
}
```

- [ ] **Step 4: Verify**

Run: `npm test`, `npx tsc --noEmit 2>&1 | grep -v '^\.next/'`, `npm run build`.

**Live verification** — the migration is not applied yet, so `task_updates` and the unique index do not exist. Say plainly which checks that made unreachable. What you **can** verify now is `startTask` and `deleteTask` against the existing `project_tasks` table, including that a task belonging to another org cannot be started or deleted. Do that with a test user created via `admin.auth.admin.createUser`, signed in through the anon client so RLS applies, and clean up afterwards.

- [ ] **Step 5: Commit**

```bash
git add "app/(app)/projects/actions.ts" lib/retrieval/projects.ts lib/retrieval/__tests__/projects.test.ts
git commit -m "feat: add task start, progress updates, and delete"
```

---

### Task 3: The task card, and two display fixes

**Files:**
- Modify: `components/ProjectBoard.tsx`, `app/(app)/projects/[id]/page.tsx`, `components/SuggestionCards.tsx`

**Interfaces:**
- Consumes: `startTask`, `addUpdate`, `deleteTask` from `app/(app)/projects/actions.ts`; `ProjectTaskDetail` from `lib/projects/types.ts`

- [ ] **Step 1: Rework the task card**

In `components/ProjectBoard.tsx`, `TaskRow` currently takes `ProjectTaskView` and renders a checkbox, title, rationale, and error. Extend it to take `ProjectTaskDetail` and add, in this order beneath the rationale:

1. **The log**, when `task.updates.length > 0` — each entry as its date (`new Date(u.created_at).toLocaleDateString()`) in `--font-space-mono` at `text-xs text-[var(--ink-muted)]`, followed by its body. Oldest first, which is the order it arrives in.
2. **An add-update form** — a `<textarea name="body" rows={2}>` with `defaultValue={defaultValueOf(state.values, 'body')}` and a submit button reading "Add update". Hidden `task_id` and `project_id`. Show `fieldErrors.body` beneath it when present.
3. **A start control**, rendered only when `task.status === 'todo'`, reading "Start this".
4. **A delete control**, always available, reading "Remove". Give it `aria-label={`Remove "${task.title}"`}` so it is distinguishable from every other Remove on the page.

Each of the four is its own `<form>` with its own `useActionState`, matching how `AddTask` and `Resuggest` already work in this file — a single shared form cannot post to four different actions.

Show the task's state next to the "suggested" chip: nothing for `todo`, `in progress` for `active`, and the existing done treatment.

- [ ] **Step 2: Clamp the goal heading**

`app/(app)/projects/[id]/page.tsx` renders the goal as `text-4xl`. A long goal — and the on-ramp encourages one — takes over the page. Reduce it to `text-2xl` and add `line-clamp-3` so the heading stays a heading. Put the full goal in a `title` attribute so it is still readable in full on hover.

The `line-clamp-3` utility ships with Tailwind 4 by default; confirm it renders rather than assuming, since a missing utility fails silently as an unclamped heading.

- [ ] **Step 3: Shorten the prefill**

`components/SuggestionCards.tsx` builds the "Start a project" link as `` `${title}: ${reason}` ``, which seeds a full sentence the founder then edits around — the observed cause of a sprawling goal. Seed just the job title, so the field starts as a short phrase they extend:

```tsx
href={`/projects/new?goal=${encodeURIComponent(titleBySlug[s.jtbd_slug] ?? s.jtbd_slug)}`}
```

Leave the card's own link to `/library/<slug>` and the two-sibling-link structure alone.

- [ ] **Step 4: Verify**

Run: `npm test`, `npx tsc --noEmit 2>&1 | grep -v '^\.next/'`, `npm run build` with all three project routes present and `maxDuration: 300` still listed for `/projects/new` and `/projects/[id]` in `.next/server/functions-config-manifest.json`.

Say plainly that the log cannot be exercised until the owner applies the migration.

- [ ] **Step 5: Commit**

```bash
git add components/ProjectBoard.tsx "app/(app)/projects/[id]/page.tsx" components/SuggestionCards.tsx
git commit -m "feat: show task progress, and stop the goal heading taking over"
```

---

## Owner verification

**Run the migration first** — `supabase/migrations/2026-08-06-task-progress.sql`. It deletes duplicate rows before creating the index; the reported count of what it will remove is in Task 1's report.

1. The five duplicated cards are gone, one of each remains, and your own added tasks are untouched.
2. "Start this" moves a card to in progress.
3. Add an update; it appears with today's date. Add another; both are there, oldest first.
4. "Remove" deletes a task, and its updates go with it.
5. Complete a task and immediately click "Suggest what else would help" — no duplicate appears. This is the race that produced the original bug.
6. A long goal no longer swallows the page.
7. "Start a project" from a dashboard card seeds a short goal, not a paragraph.
