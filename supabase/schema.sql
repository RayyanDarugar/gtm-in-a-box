-- ---------- enums ----------
create type stage_enum as enum (
  'pre_idea_concept', 'early_build_prelaunch', 'launched_early_traction', 'scaling'
);
create type company_type_enum as enum (
  'b2b_saas', 'consumer', 'dev_tool_infra', 'other'
);
create type confidence_enum as enum (
  'unproven', 'directional', 'validated_once', 'repeated_successfully'
);
create type project_status_enum as enum ('active', 'done', 'abandoned');
create type task_status_enum    as enum ('todo', 'active', 'done');
create type task_source_enum    as enum ('suggested', 'user');

-- ---------- knowledge base ----------
create table jtbd (
  id          uuid primary key default gen_random_uuid(),
  slug        text unique not null,
  title       text not null,
  so_that     text not null,
  stage_group text not null,
  sort_order  int not null,
  guide_md    text,
  status      text not null default 'published' check (status in ('published', 'proposed'))
);

create table motions (
  slug  text primary key,
  label text not null
);

create table companies (
  slug             text primary key,
  name             text not null,
  stage            stage_enum,
  company_type     company_type_enum,
  one_line_summary text,
  primary_motions  text[] default '{}',
  notes            text
);

create table contributors (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  normalized_name text unique not null,
  email           text,
  bio             text
);

create table playbooks (
  id                uuid primary key default gen_random_uuid(),
  source            text not null check (source in ('sheet', 'in_app')),
  source_hash       text unique,
  status            text not null default 'published'
                      check (status in ('published', 'needs_review')),
  visibility        text not null default 'public',
  contributor_id    uuid references contributors(id),
  company_slug      text references companies(slug),
  jtbd_id           uuid not null references jtbd(id),
  motion_raw        text,
  one_sentence      text not null,
  what_we_tried     text,
  use_when          text,
  do_not_use_when   text,
  desired_outcome   text,
  progress_signals  text,
  inputs_required   text,
  outputs_produced  text,
  what_worked       text,
  what_did_not_work text,
  evidence          text,
  confidence        confidence_enum,
  customization     text,
  owner_reviewed    text,
  open_questions    text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index playbooks_jtbd_idx on playbooks (jtbd_id);
create index playbooks_status_idx on playbooks (status);

create table playbook_motions (
  playbook_id uuid references playbooks(id) on delete cascade,
  motion_slug text references motions(slug),
  primary key (playbook_id, motion_slug)
);

create table assets (
  id          uuid primary key default gen_random_uuid(),
  playbook_id uuid not null references playbooks(id) on delete cascade,
  url         text,
  label       text,
  kind        text not null default 'doc'
                check (kind in ('tool', 'repo', 'template', 'doc', 'site'))
);
create index assets_playbook_idx on assets (playbook_id);

-- ---------- tenants ----------
create table orgs (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  slug           text unique not null,
  description    text,
  problem_solved text,
  icp            text,
  stage          stage_enum,
  company_type   company_type_enum,
  target_motions text[] default '{}',
  invite_code    text unique not null,
  created_at     timestamptz not null default now()
);

create table profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  org_id     uuid not null references orgs(id) on delete cascade,
  full_name  text,
  email      text not null,
  created_at timestamptz not null default now()
);
create index profiles_org_idx on profiles (org_id);

alter table jtbd add column proposed_by uuid references profiles(id) on delete set null;
create index jtbd_status_idx on jtbd (status);

-- Kept apart from guide_md on purpose: guide_md is the public guide rendered on
-- the library card and injected into every brief, so a proposer's private
-- reasoning must never land in it. Cleared when a proposal is approved.
alter table jtbd add column proposal_rationale text;

alter table playbooks add column created_by uuid references profiles(id) on delete set null;
create index playbooks_created_by_idx on playbooks (created_by);

-- Bind an app contributor to the account that created it. Sheet-imported
-- contributors keep a null profile_id and are never auto-matched by name.
alter table contributors add column profile_id uuid unique references profiles(id) on delete set null;

-- Hive-wide GTM tool directory. Global like contributors/playbooks, not
-- org-scoped: the point is founders across orgs sharing what they've used.
-- Created here rather than beside `assets` above because `created_by`
-- references `profiles`, which does not exist yet at that point in this
-- file — moving it back up breaks a fresh-database run.
create table tools (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  normalized_name text unique not null,
  link            text,
  category        text not null
                    check (category in (
                      'CRM & sales engagement',
                      'Marketing automation & email',
                      'Advertising & paid media',
                      'Analytics & attribution',
                      'Data, enrichment & intent',
                      'Content, SEO & social',
                      'Scheduling & meetings',
                      'Community & support',
                      'Other'
                    )),
  created_by      uuid references profiles(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index tools_category_idx on tools (category);

-- Reviews are the actual knowledge — a tool with no reviews is just a name.
-- Many reviews per tool are expected and intentional.
create table tool_reviews (
  id              uuid primary key default gen_random_uuid(),
  tool_id         uuid not null references tools(id) on delete cascade,
  contributor_id  uuid references contributors(id),
  created_by      uuid references profiles(id) on delete set null,
  rating          numeric(2,1) not null
                    check (rating >= 0.5 and rating <= 5 and mod(rating * 2, 1) = 0),
  use_case        text,
  good_for        text,
  bad_for         text,
  tips_and_tricks text,
  created_at      timestamptz not null default now(),
  unique (tool_id, created_by)
);
create index tool_reviews_tool_idx on tool_reviews (tool_id, created_at desc);

create table org_context_docs (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references orgs(id) on delete cascade,
  kind           text not null check (kind in ('upload', 'url')),
  label          text,
  source_url     text,
  storage_path   text,
  extracted_text text not null,
  created_at     timestamptz not null default now()
);

-- ---------- generated ----------
create table briefs (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references orgs(id) on delete cascade,
  jtbd_id      uuid not null references jtbd(id),
  content      jsonb not null,
  corpus_hash  text not null,
  profile_hash text not null,
  model        text not null,
  created_at   timestamptz not null default now(),
  unique (org_id, jtbd_id)
);

create table suggestions (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid unique not null references orgs(id) on delete cascade,
  content      jsonb not null,
  profile_hash text not null,
  created_at   timestamptz not null default now()
);

create table chats (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references orgs(id) on delete cascade,
  title      text,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index chats_created_by_idx on chats (created_by);

create table messages (
  id         uuid primary key default gen_random_uuid(),
  chat_id    uuid not null references chats(id) on delete cascade,
  role       text not null check (role in ('user', 'assistant')),
  content    text not null,
  citations  jsonb,
  created_at timestamptz not null default now()
);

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

-- Enforced at the database because the read-to-write window in suggestTasks
-- (board read, then a model call, then insert) is long enough for two
-- completions a minute apart to both read a board missing the other's result.
create unique index project_tasks_unique_job
  on project_tasks (project_id, jtbd_id)
  where jtbd_id is not null;

-- An append-only progress log. Entries are never edited or overwritten — the
-- history is the point.
create table task_updates (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references project_tasks(id) on delete cascade,
  body       text not null,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index task_updates_task_idx on task_updates (task_id, created_at);

-- A bookmark: one founder saving one playbook for later. Personal, not
-- org-scoped — two people at the same org can save different things, same
-- as nobody else's chats show up in your sidebar.
create table saved_playbooks (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references profiles(id) on delete cascade,
  playbook_id uuid not null references playbooks(id) on delete cascade,
  created_at  timestamptz not null default now(),
  unique (profile_id, playbook_id)
);
create index saved_playbooks_profile_idx on saved_playbooks (profile_id, created_at desc);

-- ---------- row level security ----------
alter table jtbd             enable row level security;
alter table motions          enable row level security;
alter table companies        enable row level security;
alter table contributors     enable row level security;
alter table playbooks        enable row level security;
alter table playbook_motions enable row level security;
alter table assets           enable row level security;
alter table tools            enable row level security;
alter table tool_reviews     enable row level security;

create policy kb_read on jtbd for select to authenticated using (status = 'published' or proposed_by = auth.uid());
create policy kb_read on motions          for select to authenticated using (true);
create policy kb_read on companies        for select to authenticated using (true);
create policy kb_read on contributors     for select to authenticated using (true);
create policy kb_read on playbooks        for select to authenticated using (status = 'published');
create policy kb_read on tools            for select to authenticated using (true);
create policy kb_read on tool_reviews     for select to authenticated using (true);
-- Assets carry URLs and labels the model pulled out of a founder's document,
-- and ingestion is the first thing to attach them to rows that are not
-- public. Scope the read to the playbooks the caller can already see: the
-- subquery is itself RLS-filtered, so it resolves to every published playbook
-- plus the caller's own drafts (see own_drafts_read below).
create policy kb_read on playbook_motions for select to authenticated
  using (playbook_id in (select id from playbooks));
create policy kb_read on assets for select to authenticated
  using (playbook_id in (select id from playbooks));

alter table orgs             enable row level security;
alter table profiles         enable row level security;
alter table org_context_docs enable row level security;
alter table briefs           enable row level security;
alter table suggestions      enable row level security;
alter table chats            enable row level security;
alter table messages         enable row level security;
alter table projects         enable row level security;
alter table project_tasks    enable row level security;
alter table task_updates     enable row level security;
alter table saved_playbooks  enable row level security;

create function current_org_id() returns uuid
  language sql stable security definer set search_path = public as $$
  select org_id from profiles where id = auth.uid()
$$;

create policy own_org on orgs for select to authenticated
  using (id = current_org_id());
create policy own_org_update on orgs for update to authenticated
  using (id = current_org_id());

create policy own_profile on profiles for select to authenticated
  using (org_id = current_org_id());

create policy own_docs on org_context_docs for all to authenticated
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy own_briefs on briefs for all to authenticated
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy own_suggestions on suggestions for all to authenticated
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy own_chats on chats for all to authenticated
  using (org_id = current_org_id()) with check (org_id = current_org_id());
create policy own_messages on messages for all to authenticated
  using (chat_id in (select id from chats where org_id = current_org_id()))
  with check (chat_id in (select id from chats where org_id = current_org_id()));

-- `for all` is right here and differs from the contribute tables, which needed
-- per-operation policies because their rows are globally readable. A project is
-- private to one org for every operation.
create policy own_projects on projects for all to authenticated
  using (org_id = current_org_id()) with check (org_id = current_org_id());

create policy own_project_tasks on project_tasks for all to authenticated
  using (project_id in (select id from projects where org_id = current_org_id()))
  with check (project_id in (select id from projects where org_id = current_org_id()));

-- select and insert only: no update or delete policy, so the append-only
-- invariant on task_updates is enforced by the database, not just
-- convention. Task deletion still cascades — FK-triggered cascade deletes
-- bypass row security entirely.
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

create policy own_saved_playbooks on saved_playbooks for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());

create policy propose_jtbd on jtbd for insert to authenticated
  with check (status = 'proposed' and proposed_by = auth.uid());

-- Ingestion writes playbooks as needs_review so an unfinished draft cannot
-- reach a prompt — status is widened from published-only to admit that.
create policy contribute_playbook on playbooks for insert to authenticated
  with check (
    source = 'in_app'
    and status in ('published', 'needs_review')
    and source_hash is null
    and created_by = auth.uid()
  );

-- Reading your own drafts. Additive: kb_read still exposes every published
-- playbook to everyone, and Postgres ORs permissive policies together, so
-- this widens visibility to your own drafts and nothing else.
create policy own_drafts_read on playbooks for select to authenticated
  using (status = 'needs_review' and created_by = auth.uid());

-- Let a contributor remove their own in-app playbook, so a failed multi-step
-- insert can be rolled back instead of orphaning a half-written row.
create policy contribute_playbook_delete on playbooks for delete to authenticated
  using (source = 'in_app' and created_by = auth.uid());

-- Finishing a draft. `using` restricts this to drafts you created, so a
-- published playbook cannot be edited through this path; `with check`
-- governs what the row may become, and pinning created_by there stops the
-- row being handed to someone else on the way out.
create policy contribute_playbook_update on playbooks for update to authenticated
  using (source = 'in_app' and status = 'needs_review' and created_by = auth.uid())
  with check (source = 'in_app' and source_hash is null and created_by = auth.uid());

create policy contribute_playbook_motions on playbook_motions for insert to authenticated
  with check (
    playbook_id in (
      select id from playbooks where source = 'in_app' and created_by = auth.uid()
    )
  );

-- Replacing a draft's motions on save. The subquery reads playbooks under
-- the caller's own RLS, so own_drafts_read is what makes a draft reachable
-- here at all.
create policy contribute_playbook_motions_delete on playbook_motions for delete to authenticated
  using (
    playbook_id in (
      select id from playbooks where source = 'in_app' and created_by = auth.uid()
    )
  );

create policy contribute_assets on assets for insert to authenticated
  with check (
    playbook_id in (
      select id from playbooks where source = 'in_app' and created_by = auth.uid()
    )
  );

-- Replacing a draft's assets on save — same reasoning as
-- contribute_playbook_motions_delete.
create policy contribute_assets_delete on assets for delete to authenticated
  using (
    playbook_id in (
      select id from playbooks where source = 'in_app' and created_by = auth.uid()
    )
  );

create policy contribute_tool on tools for insert to authenticated
  with check (created_by = auth.uid());

-- Lets a failed tool+review submission roll back the tool it just created,
-- but only while no one else has reviewed it yet. tool_reviews.tool_id is
-- on delete cascade, and FK cascades bypass RLS entirely — so an
-- unconditional version of this policy would let a tool's creator delete it,
-- and every review anyone else had attached to it, at any time after the
-- fact, not just during the failed submission this was written to unwind.
-- `is distinct from`, not `<>`: created_by goes null if a reviewer's profile
-- is later deleted, and `<> auth.uid()` evaluates to null (not true) against
-- a null created_by, which would let that now-de-authored review go
-- unnoticed by the check and the delete through. `is distinct from` treats
-- null as an ordinary unequal value, so a de-authored review still counts
-- as someone else's and still blocks the delete.
--
-- The `not exists` subquery below reads `tool_reviews` under the caller's
-- own RLS, and only sees other people's reviews because `kb_read` on
-- tool_reviews is `using (true)`. If that read policy is ever narrowed to
-- own-rows-only, the subquery would find nothing regardless of who else
-- reviewed the tool, `not exists` would be true unconditionally, and this
-- guard would silently stop guarding while still looking correct.
create policy contribute_tool_delete on tools for delete to authenticated
  using (
    created_by = auth.uid()
    and not exists (
      select 1 from tool_reviews r
      where r.tool_id = tools.id and r.created_by is distinct from auth.uid()
    )
  );

create policy contribute_tool_review on tool_reviews for insert to authenticated
  with check (created_by = auth.uid());

-- Lets a contributor revise their own review — typos and updated
-- experience — without opening a second row. `unique (tool_id, created_by)`
-- above means a second submission for the same tool now fails instead of
-- silently padding the count, so an edit path is this policy's only way to
-- fix one. `with check` re-pins created_by so a row can't be reattributed to
-- someone else on the way out.
create policy contribute_tool_review_update on tool_reviews for update to authenticated
  using (created_by = auth.uid()) with check (created_by = auth.uid());

create policy contribute_contributor on contributors for insert to authenticated
  with check (profile_id = auth.uid());

create policy own_contributor_update on contributors for update to authenticated
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid());
