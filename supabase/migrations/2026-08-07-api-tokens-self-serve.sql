-- Self-serve MCP token minting from /account.
--
-- The table shipped with a select-only policy in anticipation of this page.
-- These two complete it, scoped identically: a founder may create and revoke
-- their own tokens and no one else's.
--
-- Unlike the MCP tools, which run on the service client and bypass RLS, these
-- actions use the request-scoped client — there is a real session here, so the
-- policies do the work rather than hand-written filters.
create policy own_api_tokens_insert on api_tokens for insert to authenticated
  with check (profile_id = auth.uid());

create policy own_api_tokens_delete on api_tokens for delete to authenticated
  using (profile_id = auth.uid());
