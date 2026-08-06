-- resolveContributorId never wrote contributors.email, so the Hive directory's
-- "reach out to them" link has been dead for every contributor the app created
-- (imported rows carry an address from the source sheet). The app now sets it
-- on insert and backfills it on the owner's next contribution — which needs an
-- update policy, since contributors previously allowed only select and insert.
drop policy if exists own_contributor_update on contributors;

create policy own_contributor_update on contributors for update to authenticated
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid());
