-- Bearer tokens for the MCP server.
--
-- These are an IDENTITY, not a security boundary: a contribution needs an
-- author and company context needs a company, and without a per-founder token
-- both would depend on the calling agent honestly reporting who it is.
create table api_tokens (
  id           uuid primary key default gen_random_uuid(),
  profile_id   uuid not null references profiles(id) on delete cascade,
  -- SHA-256 of the token. The token itself is shown once at mint time and is
  -- unrecoverable afterwards.
  token_hash   text unique not null,
  label        text not null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);
create index api_tokens_profile_idx on api_tokens (profile_id);

alter table api_tokens enable row level security;

-- Verification runs on the service client, before any identity exists, so it
-- does not pass through this policy. The policy exists so a future UI can list
-- a founder's own tokens. Deliberately select-only: revocation is deleting the
-- row, and until there is a UI for it that happens through the service client.
create policy own_api_tokens on api_tokens for select to authenticated
  using (profile_id = auth.uid());
