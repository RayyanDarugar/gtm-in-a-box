-- Let a contributor remove their own in-app playbook, so a failed multi-step
-- insert can be rolled back instead of orphaning a half-written row.
create policy contribute_playbook_delete on playbooks for delete to authenticated
  using (source = 'in_app' and created_by = auth.uid());

-- Bind an app contributor to the account that created it. Sheet-imported
-- contributors keep a null profile_id and are never auto-matched by name.
alter table contributors add column profile_id uuid unique references profiles(id) on delete set null;

drop policy contribute_contributor on contributors;
create policy contribute_contributor on contributors for insert to authenticated
  with check (profile_id = auth.uid());
