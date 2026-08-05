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

alter table saved_playbooks enable row level security;

create policy own_saved_playbooks on saved_playbooks for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
