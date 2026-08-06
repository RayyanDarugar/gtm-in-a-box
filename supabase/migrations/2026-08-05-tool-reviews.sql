-- Hive-wide GTM tool directory. Global like contributors/playbooks, not
-- org-scoped: the point is founders across orgs sharing what they've used.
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

alter table tools        enable row level security;
alter table tool_reviews enable row level security;

create policy kb_read on tools        for select to authenticated using (true);
create policy kb_read on tool_reviews for select to authenticated using (true);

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
