-- Ground truth for who actually created a contributed playbook.
-- Sheet-imported rows leave this null.
alter table playbooks add column created_by uuid references profiles(id) on delete set null;
create index playbooks_created_by_idx on playbooks (created_by);

-- Bind a contributed playbook to its author.
drop policy contribute_playbook on playbooks;
create policy contribute_playbook on playbooks for insert to authenticated
  with check (
    source = 'in_app'
    and status = 'published'
    and source_hash is null
    and created_by = auth.uid()
  );

-- Child rows may only be attached to a playbook the caller created.
drop policy contribute_playbook_motions on playbook_motions;
create policy contribute_playbook_motions on playbook_motions for insert to authenticated
  with check (
    playbook_id in (
      select id from playbooks where source = 'in_app' and created_by = auth.uid()
    )
  );

drop policy contribute_assets on assets;
create policy contribute_assets on assets for insert to authenticated
  with check (
    playbook_id in (
      select id from playbooks where source = 'in_app' and created_by = auth.uid()
    )
  );
