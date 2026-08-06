-- Ingestion writes playbooks as needs_review so an unfinished draft cannot
-- reach a prompt. The contribute policies predate that idea and assume every
-- in-app playbook is born published, so as written they reject the insert,
-- hide the row from its own author, and offer no way to finish it. These four
-- changes let a founder create, read, finish, and re-file their own drafts —
-- and nobody else's.

-- 1. Inserting a draft. Widened from status = 'published' only.
drop policy if exists contribute_playbook on playbooks;
create policy contribute_playbook on playbooks for insert to authenticated
  with check (
    source = 'in_app'
    and status in ('published', 'needs_review')
    and source_hash is null
    and created_by = auth.uid()
  );

-- 2. Reading your own drafts. Additive: kb_read still exposes every published
--    playbook to everyone, and Postgres ORs permissive policies together, so
--    this widens visibility to your own drafts and nothing else.
drop policy if exists own_drafts_read on playbooks;
create policy own_drafts_read on playbooks for select to authenticated
  using (status = 'needs_review' and created_by = auth.uid());

-- 3. Finishing a draft. `using` restricts this to drafts you created, so a
--    published playbook cannot be edited through this path; `with check`
--    governs what the row may become, and pinning created_by there stops the
--    row being handed to someone else on the way out.
drop policy if exists contribute_playbook_update on playbooks;
create policy contribute_playbook_update on playbooks for update to authenticated
  using (source = 'in_app' and status = 'needs_review' and created_by = auth.uid())
  with check (source = 'in_app' and source_hash is null and created_by = auth.uid());

-- 4. Replacing a draft's motions and assets on save. The subqueries read
--    playbooks under the caller's own RLS, so policy 2 is what makes a draft
--    reachable here at all.
drop policy if exists contribute_playbook_motions_delete on playbook_motions;
create policy contribute_playbook_motions_delete on playbook_motions for delete to authenticated
  using (
    playbook_id in (
      select id from playbooks where source = 'in_app' and created_by = auth.uid()
    )
  );

drop policy if exists contribute_assets_delete on assets;
create policy contribute_assets_delete on assets for delete to authenticated
  using (
    playbook_id in (
      select id from playbooks where source = 'in_app' and created_by = auth.uid()
    )
  );

-- Assets carry URLs and labels the model pulled out of a founder's document,
-- and this phase is the first thing to attach them to rows that are not
-- public. Scope the read to the playbooks the caller can already see: the
-- subquery is itself RLS-filtered, so it resolves to every published playbook
-- plus the caller's own drafts, which is the visibility the policies above
-- already establish.
drop policy if exists kb_read on assets;
create policy kb_read on assets for select to authenticated
  using (playbook_id in (select id from playbooks));

drop policy if exists kb_read on playbook_motions;
create policy kb_read on playbook_motions for select to authenticated
  using (playbook_id in (select id from playbooks));
