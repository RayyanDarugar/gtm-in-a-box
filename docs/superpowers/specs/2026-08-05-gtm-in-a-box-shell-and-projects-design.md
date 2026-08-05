# GTM-in-a-Box — App Shell and Projects

**Date:** 2026-08-05
**Status:** Approved
**Extends:** `2026-08-03-gtm-in-a-box-design.md` (the original design spec; section references below of the form §7.5 point at that document)

---

## 1. Purpose

Two changes, sequenced as two phases in one spec.

**Phase 3a — the app shell.** Replace per-page headers with one persistent left sidebar modelled on Harmonic AI: grouped nav that exposes live content rather than bare links, and an account control pinned to the bottom. Chat becomes a drawer available on every screen instead of a rail that consumes a third of the dashboard.

**Phase 3b — projects.** A founder states a goal in their own words — "Market to developers to hit 1000 users by end of August" — and the system proposes the GTM jobs that serve it, tracks them as they move, and reconsiders what's next each time one is finished.

They are sequenced shell-first because Projects and Chats need somewhere to live. Building projects first would mean building its navigation twice. The shell is independently valuable, so 3a is a clean stopping point if priorities change.

## 2. Non-goals

Deliberately excluded. Each was considered and cut.

- **Per-task due dates.** The project carries one optional target date. Dates on every task turn a focus tool into a scheduler.
- **Assigning tasks to co-founders.** Projects are org-scoped and shared, but unassigned. A two-person company does not need a work queue.
- **Reminders or notifications.** No email, no digest, no nagging.
- **Progress percentages.** A count of done-over-total, not a bar implying a schedule that does not exist.
- **Project templates.** The suggestion loop is the template.
- **Playbook-level tasks.** Tasks link to jobs. A job already carries its playbooks, and most have one to three today.
- **Reordering by drag.** Suggested order plus manual add is enough to start.

## 3. Phase 3a — the app shell

### 3.1 Route group

Introduce `app/(app)/` and move `dashboard`, `library/[slug]`, `hive`, `contribute`, `admin/proposals` into it, adding `projects` and `chats`. `app/(auth)/*` and `app/onboarding` stay outside — no sidebar on auth or first-run screens. `app/page.tsx` (landing) also stays outside.

`app/(app)/layout.tsx` renders the sidebar, the chat drawer, and the page. It performs one batched data fetch for the sidebar (§3.2) and passes the result down. Every page inside the group pays for that fetch, so it is one round of queries, not one per section.

The layout resolves session and profile once and redirects to `/sign-in` when either is missing, removing that duplicated preamble from each page.

### 3.2 Sidebar

`components/Sidebar.tsx`. Three groups:

**Work**
- **Projects** — count badge of active projects; the active ones listed by goal, truncated
- **Chats** — recent conversations listed by `chats.title`

**GTM Library**
- The eight stage bands, each with its count of published jobs. Clicking a band goes to the dashboard anchored to that section.

**(ungrouped, below)**
- **Contribute**
- **Review** — pending proposal count; rendered only when `isAdmin(profile.email)` passes. The page and its actions enforce this themselves (§7.8 of the original spec); the sidebar is a link, not a gate.

The sidebar fetch returns: active projects (id, goal), recent chats (id, title), per-band job counts, and — for admins only — the pending proposal count. Every query is RLS-scoped; the admin count uses the service client only after `isAdmin` passes, consistent with `/admin/proposals`.

Sidebar data must be wrapped in try/catch. A failing sidebar query renders the sidebar in a reduced state; it never takes down the page inside it. This codebase has had seven unhandled 500s from unwrapped throwing helpers.

### 3.3 Account menu

`components/AccountMenu.tsx`, pinned to the sidebar's bottom edge. Shows the signed-in name (falling back to email) and the workspace name, and opens a menu with sign-out. It replaces whatever per-page sign-out exists today.

### 3.4 Chat drawer

`components/ChatDrawer.tsx`. A docked control on every screen in the group; opening it slides a panel over the current page. It **reuses `ChatPane`** rather than reimplementing the streaming, citation parsing, or error handling.

This fixes an existing defect. `ChatPane` holds the chat id in a `useRef`, so every page load silently starts a new conversation and past chats are unreachable — they are in the database with no route to them. The drawer and the Chats tab must share one chat id, so a conversation started in the drawer continues in the tab. Chat id moves to shared state (URL for `/chats/[id]`, lifted state for the drawer) and the "new chat" action becomes explicit rather than incidental.

### 3.5 Screens added in 3a

- `/chats` — list of conversations, most recent first, each showing title and last activity.
- `/chats/[id]` — one conversation full-screen, same component as the drawer.

`chats.title` is already populated — `app/api/chat/route.ts` sets it to the first question truncated to 80 characters when it creates the row. Both screens can render it as-is; no backfill and no title generation needed.

### 3.6 Dashboard changes

The right-hand chat rail is removed and the library grid takes the full width. Suggested actions (§7.5) stay where they are and gain a "Start a project from this" affordance (§4.5).

## 4. Phase 3b — projects

### 4.1 Data model

```sql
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
  -- suggestion time; for a founder's own item it is what they typed.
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
```

`title` is always stored, even for a linked job, and `jtbd_id` is an optional link rather than the task's identity. This matters for deletion: `on delete set null` is an *update*, and a check constraint of the form "either a job or a title" would be evaluated during that update — so removing a job would fail outright on any title-less task rather than degrading it. Copying the title makes the task survive on its own terms; it stops deep-linking and keeps its label and its place in the project.

The trade-off is a denormalized title that can drift if a job is renamed. That is the right way round: a task is a record of what the founder decided to work on, not a live view of the catalog.

**RLS.** Both tables org-scoped, following the `own_chats` / `own_briefs` pattern:

```sql
create policy own_projects on projects for all to authenticated
  using (org_id = current_org_id()) with check (org_id = current_org_id());

create policy own_project_tasks on project_tasks for all to authenticated
  using (project_id in (select id from projects where org_id = current_org_id()))
  with check (project_id in (select id from projects where org_id = current_org_id()));
```

`for all` is correct here and differs from the contribute tables, which needed per-operation policies because their rows are globally readable. Projects are private to one org for every operation.

Ships as a migration in `supabase/migrations/`, mirrored into `supabase/schema.sql`, applied by the owner. Migrations are not re-runnable.

### 4.2 The suggestion loop

Three entry points, one code path.

1. **On create** — the goal, the org profile, and the catalog of published jobs go to the model, which returns an ordered set of jobs that serve the goal.
2. **On completing a task** — it reconsiders what remains against the goal and proposes what is next. One model call per completion, so cost tracks real progress.
3. **On request** — a re-suggest control, for when the plan changes without a task finishing.

All three call one function. The trigger differs; the prompt and validation do not.

### 4.3 Prompt construction

Follows §6 of the original spec exactly.

- Block order `system → job catalog → org context → goal and current tasks`, with the single `cache_control` breakpoint on the **job catalog**. The catalog is identical for every tenant, so it caches across all of them. Anything company-specific placed before the breakpoint drops the hit rate to zero silently — a test must guard the order, as `lib/prompts/__tests__/brief.test.ts` does for briefs.
- The catalog carries each published job's id, title, `so_that`, and playbook count. Playbook counts matter: a job with no live coverage is a weaker suggestion, and the model should be told so rather than discovering it later.
- Structured output. Every object needs `additionalProperties: false`; `minItems` and `minLength` are unsupported and must not appear.
- Model and effort from `lib/prompts/model.ts`. This path is a new `CallPath` entry.

### 4.4 Citation integrity

The model returns `jtbd_id`s. Every returned id is validated against the allowlist of published job ids that were actually injected — the same rule as brief citations and chat markers. **An id outside the allowlist is dropped, never rendered, and never written.** The model does not get to invent a card.

Each suggested task also carries a one-line `rationale` explaining why this job serves this goal. Stored on the task and shown in the UI.

Already-present and already-completed jobs are excluded from re-suggestion so the loop cannot propose what is done.

### 4.5 Screens

- **`/projects`** — active projects with goal, target date, and done-over-total counts. Completed projects collapsed below.
- **`/projects/[id]`** — the goal, the task list, and controls to complete a task, add your own, and re-suggest. Suggested tasks are visually distinguishable from your own and show their rationale. A linked job task deep-links to `/library/[slug]`.
- **`/projects/new`** — one field for the goal, one optional target date. Submitting runs the first suggestion pass.

Every server action returns an `ActionState` and never throws. Forms echo submitted values back on failure via `lib/form-values.ts` — React 19 resets uncontrolled inputs on every submission, so a goal typed into a blank form is otherwise lost on any error.

### 4.6 Dashboard suggestions become the on-ramp

Each card in `SuggestionCards` (§7.5) gains "Start a project from this," linking to `/projects/new` with the goal pre-filled from the suggestion's job and reason. The existing suggestion code is unchanged otherwise. This is what keeps the two suggesters complementary: the dashboard answers "where do I begin," a project answers "what is next here," and the first feeds the second.

## 5. Testing

Unit-testable and therefore tested:

- Suggestion-response validation: ids outside the allowlist dropped; already-present and completed jobs excluded; malformed responses degrade to an empty set rather than throwing.
- Prompt block order and the cache breakpoint's position, guarding §4.3.
- Task construction always sets a title, for suggested and user-added tasks alike, so a task is never unlabelled.
- Sidebar grouping and counts from a fixture.

Not unit-tested, verified by the owner in the running app: RLS isolation between orgs, the drawer and Chats tab sharing one chat id, and suggestion quality.

## 6. Risks

- **Suggestion quality is the whole feature.** If proposed jobs read as generic, projects become a to-do list with extra steps. The `so_that` text and playbook counts in the catalog are what ground it; the rationale line is what makes quality visible rather than assumed.
- **Five of fifteen categories currently have no live coverage**, because ten playbooks are quarantined pending `[NEED FROM …]` fields. The loop will suggest jobs that open onto an empty shelf. Playbook counts in the catalog let the model weigh this, but the real fix is content, not code.
- **The shell fetch is on every page.** If it grows past a few small queries it becomes a tax on every navigation.
