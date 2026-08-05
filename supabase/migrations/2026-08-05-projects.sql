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
