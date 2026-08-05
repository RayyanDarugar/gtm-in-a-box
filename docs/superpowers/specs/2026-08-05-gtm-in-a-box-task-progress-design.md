# GTM-in-a-Box — Task Progress and the Duplicate Defect

**Date:** 2026-08-05
**Status:** Approved
**Extends:** `2026-08-05-gtm-in-a-box-shell-and-projects-design.md` §4 (projects, shipped)

---

## 1. Purpose

Two things, shipped together because both live in `project_tasks` and both need the same migration — one round trip for the owner rather than two.

**A defect.** Suggested tasks duplicate. Observed on the first real project: five duplicated jobs across two collisions.

**A gap.** A task can only be not-done or done. The owner's words: *"I start on a card, I can only mark it as done or not done. I'd want to note what I'm doing and iterate with it over time."* A card is where real work happens and there is nowhere to record it.

## 2. The duplicate defect

### 2.1 Root cause

Reproduced from live data:

```
21:02:25.382  sort=3,4      ICP definition, Positioning
21:02:25.439  sort=3,4,5    ICP definition, Positioning, Brand          (57ms later)
21:03:31.895  sort=6,7,8,9  Website, Founder-led, Social, Early-customer
21:03:46.026  sort=6,7,8,9  Website, Founder-led, Social, Measurement    (14s later)
```

Both pairs reused the same `sort_order` base, which proves both runs read the board before either wrote.

`suggestTasks` reads the current task list to build its exclude set, then makes a model call, then inserts. **The read-to-write window is the duration of the model call — ten to twenty seconds — not milliseconds.** Two completions marked in the same minute, or a completion overlapping a manual re-suggest, both read a board that does not yet contain the other's results.

This was originally triaged as a rare concurrent-co-founder scenario and deferred. That was wrong: it is near-certain for one person clicking at a normal pace, and it happened on first use.

### 2.2 Why application-level checks are not enough

Widening the exclude set, re-reading before insert, or disabling the button while in flight all narrow the window without closing it — two requests can still interleave between any read and any write, and a co-founder on another machine defeats client-side guards entirely. The constraint has to live in the database.

### 2.3 Fix

- **A partial unique index** on `(project_id, jtbd_id) where jtbd_id is not null`. Partial because a founder's own tasks carry a null `jtbd_id` and several of those are legitimate; Postgres treats NULLs as distinct anyway, but the predicate states the intent.
- **Conflict-ignoring inserts** for suggested tasks, so a batch that partially overlaps still lands its genuinely new rows instead of failing whole. A plain insert against the new index would reject the entire batch.
- **Backfill:** delete existing duplicates, keeping the earliest row of each `(project_id, jtbd_id)` group, before creating the index. The index cannot be created while duplicates exist.
- **A delete affordance** on every task. The five duplicates are currently unremovable from the UI, which is what turned a transient bug into permanent damage.

## 3. Task progress

### 3.1 Data model

```sql
create table task_updates (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references project_tasks(id) on delete cascade,
  body       text not null,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index task_updates_task_idx on task_updates (task_id, created_at);
```

Append-only by design. An entry is never edited or overwritten — the history is the point, and "what I thought last week" is the part worth keeping when this is written up later.

**RLS** scoped through the ownership chain, and deliberately narrower than the
`for all` policies elsewhere in this schema. Select and insert only: no update
or delete policy exists, so append-only is enforced by the database rather than
by convention. A `for all` policy would let any org member rewrite or erase
history, contradicting the invariant stated above.

```sql
create policy own_task_updates_select on task_updates for select to authenticated
  using (task_id in (
    select t.id from project_tasks t
    join projects p on p.id = t.project_id
    where p.org_id = current_org_id()
  ));

create policy own_task_updates_insert on task_updates for insert to authenticated
  with check (task_id in (
    select t.id from project_tasks t
    join projects p on p.id = t.project_id
    where p.org_id = current_org_id()
  ));
```

Deleting a task still removes its updates: `on delete cascade` runs through
Postgres's referential-integrity path, which bypasses row security, so no
delete policy is needed for the cascade to work.

### 3.2 `active` becomes real

`task_status_enum` is already `todo | active | done` and nothing has ever set `active`. A task now moves `todo → active → done`. Starting a task is an explicit action, not a side effect of adding an update — someone may want to note something on a task they have not started.

Completing a task still triggers re-suggestion. Starting one does not: the loop reconsiders on progress, and starting is intent rather than progress.

### 3.3 Screen

On each task card: its status, the log in date order oldest-first, a box to append an update, a control to start it, and a delete. A task with no updates shows no empty log section.

## 4. Two fixes visible in the first screenshot

- **The goal heading takes over the page.** A long goal renders at full heading size. Clamp the displayed heading while keeping the full text readable.
- **The prefill makes goals long.** "Start a project" seeds `<job title>: <reason>` — a full sentence the founder then edits around, producing the sprawling goal observed. Seed something short.

## 5. Non-goals

- **Turning a completed task into a contributed playbook.** The obvious next step, and the reason the running log was chosen over a single notes field. Deliberately deferred until there is evidence the log gets used.
- **Editing or deleting an individual update.** Append-only. If this proves wrong, deleting is easy to add later; un-deleting history is not.
- **Reordering tasks by drag.**
- **Per-task assignment or due dates.** Unchanged from §2 of the projects spec.

## 6. Testing

Unit-tested at the pure level:

- `nextSortOrder` and `attachUpdates` — the ordering and log-attachment logic every write and read path shares.
- `resolveTaskUpdates`'s missing-relation branch — the pre-migration window is the highest-risk surface in this change, so it is exercised against a stubbed `PGRST205` and a stubbed `42P01` rather than a live database: both degrade to an empty log, and any other error code still throws.

Not unit-tested, verified live only:

- **Suggested-task insert de-duplication** — that a partially overlapping batch yields only the new rows. This is enforced by `project_tasks_unique_job`, the partial unique index the migration adds and has not yet been run; there is nothing for a stub to demonstrate until that index exists in the database being tested against. A stub can only echo back canned data, which would prove our code trusts the upsert's `RETURNING` over the proposed count — a real but much smaller claim than "deduplication happened."
- **Task status transitions** (`todo → active → done`, completing triggers re-suggestion, starting does not). This logic lives entirely in `app/(app)/projects/actions.ts`, which — like every action file in this app — opens with `import 'server-only'` via `lib/supabase/server`. That package throws on import outside Next's server-only bundling context; confirmed directly by attempting to import the actions module under Vitest. Reaching this behavior at the unit level would require mocking `server-only`, the multi-table Supabase chain (`project_tasks`, `projects`, `task_updates`, `jtbd`), and the Anthropic client, or restructuring the action into a DB-agnostic core — scope this fix wave does not take on. Originally listed here as tested; it was not, and this corrects that.
- The unique index actually rejecting a concurrent duplicate, RLS on `task_updates` across orgs, and that the backfill removed exactly the duplicates and nothing else.

## 7. Risks

- **The backfill deletes rows.** It must keep the earliest of each group and touch nothing else. It runs once, by hand, against live data — the highest-stakes statement in this work.
- **Conflict-ignoring inserts hide genuine errors** if written carelessly. A conflict is expected and fine; any other failure must still surface.
