-- This is the only migration in the repo that deletes rows, so the delete and
-- the index that closes the race it exposes must land together or not at
-- all: without an explicit transaction, a client that doesn't wrap pasted
-- SQL implicitly (psql without -1, unlike the Supabase SQL editor) can
-- commit the delete, then fail the create unique index on a fresh collision
-- inserted in between, leaving the database deduplicated but unprotected.
begin;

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

-- select and insert only: no update or delete policy, so the append-only
-- invariant in the comment above is enforced by the database, not just
-- convention. Task deletion still cascades — FK-triggered cascade deletes
-- bypass row security entirely, so removing a project_tasks row removes its
-- task_updates rows regardless of this policy.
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

commit;
