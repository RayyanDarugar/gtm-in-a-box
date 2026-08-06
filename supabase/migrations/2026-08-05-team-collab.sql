-- Team collaboration: let a chat be attributed to the profile that started
-- it, the same way projects already carry created_by. Nullable and
-- unbackfilled on purpose — existing chats predate this column, and NULL
-- correctly falls out of "mine" while still showing up in the org-wide view.
alter table chats add column if not exists created_by uuid references profiles(id) on delete set null;
create index if not exists chats_created_by_idx on chats (created_by);
