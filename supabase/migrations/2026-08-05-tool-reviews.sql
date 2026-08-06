-- Hive-wide GTM tool directory. Global like contributors/playbooks, not
-- org-scoped: the point is founders across orgs sharing what they've used.
create table tools (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  normalized_name text unique not null,
  link            text,
  category        text not null,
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
  created_at      timestamptz not null default now()
);
create index tool_reviews_tool_idx on tool_reviews (tool_id, created_at desc);

alter table tools        enable row level security;
alter table tool_reviews enable row level security;

create policy kb_read on tools        for select to authenticated using (true);
create policy kb_read on tool_reviews for select to authenticated using (true);

create policy contribute_tool on tools for insert to authenticated
  with check (created_by = auth.uid());

-- Mirrors contribute_playbook_delete: lets a failed tool+review submission
-- roll back the tool it just created instead of leaving an orphan with zero
-- reviews sitting in the directory.
create policy contribute_tool_delete on tools for delete to authenticated
  using (created_by = auth.uid());

create policy contribute_tool_review on tool_reviews for insert to authenticated
  with check (created_by = auth.uid());
