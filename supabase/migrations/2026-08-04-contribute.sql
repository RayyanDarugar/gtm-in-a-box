-- ---------- proposal support on jtbd ----------
alter table jtbd add column status text not null default 'published'
  check (status in ('published', 'proposed'));
alter table jtbd add column proposed_by uuid references profiles(id) on delete set null;
create index jtbd_status_idx on jtbd (status);

-- ---------- a founder may see published categories, plus their own proposals ----------
drop policy kb_read on jtbd;
create policy kb_read on jtbd for select to authenticated
  using (status = 'published' or proposed_by = auth.uid());

create policy propose_jtbd on jtbd for insert to authenticated
  with check (status = 'proposed' and proposed_by = auth.uid());

-- ---------- contribution: authenticated users may add in_app playbooks ----------
create policy contribute_playbook on playbooks for insert to authenticated
  with check (source = 'in_app' and status = 'published' and source_hash is null);

create policy contribute_playbook_motions on playbook_motions for insert to authenticated
  with check (
    playbook_id in (select id from playbooks where source = 'in_app')
  );

create policy contribute_assets on assets for insert to authenticated
  with check (
    playbook_id in (select id from playbooks where source = 'in_app')
  );

create policy contribute_contributor on contributors for insert to authenticated
  with check (true);
