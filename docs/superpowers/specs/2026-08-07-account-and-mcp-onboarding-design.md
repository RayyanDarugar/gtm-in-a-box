# `/account` — self-serve MCP onboarding

**Goal:** Let a founder connect their own Claude session without waiting on Rayyan, and
without a bearer token travelling over Slack.

**Status:** design approved 2026-08-07, not yet built.

---

## The problem

`npm run mint-token` runs on Rayyan's machine against the production database. Every
founder therefore waits on him — and worse, the token has to reach them somehow. A bearer
token that acts as that person, sitting in a Slack scrollback, is a standing credential
nobody controls.

Generated in the founder's own authenticated session, it never travels at all. That is the
argument for this page; the convenience is secondary.

This also closes Phase 6's last open item, which was "a personal account page". There is no
`/account` route today — the account menu links only to `/team`.

## The page

`app/(app)/account/page.tsx`, a server component following `app/(app)/team/page.tsx`
exactly: resolve the user, redirect to `/sign-in` if absent, read through the
request-scoped client so RLS scopes the rows.

Three things on it:

1. **Who you are** — name, email, workspace. Read-only. Editing a profile is not in scope.
2. **Connect Claude.** A button that mints a token, and below it the founder's existing
   tokens with their label, created date, and last used — each with a revoke button.
3. **What to paste.** On mint, the exact command with the token already in it:

   ```
   claude mcp add --transport http gtm "<url>/api/mcp" --header "Authorization: Bearer <token>"
   ```

   One copy, one paste. This is the actual onboarding win — the token alone still leaves a
   founder guessing at the command.

The deployment URL comes from `NEXT_PUBLIC_SITE_URL` if set, falling back to
`window.location.origin` on the client, so the command is correct in local dev and in
production without a hardcoded string.

## The one-time reveal

`mintApiToken` is a server action. It calls the same `generateApiToken` the MCP route
verifies against — never a second hashing implementation, or the prefix and algorithm drift.
It returns the plaintext **once**, in the action's return value, and stores only the hash.

Two consequences the implementation has to respect:

- **The reveal lives in client component state and nothing else.** Not in a searchParam, not
  in a cookie, not re-fetched. A reload loses it, which is correct: an unrecoverable token is
  the point, and a token still rendered on a page an hour later is the thing being avoided.
- **Do not `revalidatePath('/account')` in the mint action.** Revalidating re-renders the
  page and would clear the freshly revealed token out from under someone mid-copy. The new
  row appearing in the list can wait for the next natural navigation; the list is a
  convenience, the token is the payload. Revoking *does* revalidate, because there is nothing
  to lose.

The UI must say plainly that the token is shown once, before the founder navigates away.

## Policies

`api_tokens` currently has one select-only policy for the owner, written when the table was
added in anticipation of exactly this page. Self-serve minting needs two more, both scoped
the same way:

```sql
create policy own_api_tokens_insert on api_tokens for insert to authenticated
  with check (profile_id = auth.uid());
create policy own_api_tokens_delete on api_tokens for delete to authenticated
  using (profile_id = auth.uid());
```

The actions use the **request-scoped** client, not the service client, so these policies do
the work. This is the opposite posture from the MCP tools, and deliberately so: here there is
a real session to scope by, and RLS is available.

Revocation must verify its result. A `DELETE` matching no row returns success with zero rows
affected rather than erroring, so the action inspects `.select('id')` and reports "not found"
rather than claiming to have revoked something it did not — the same rule
`deleteOrphanedPlaybook` and `removeOrgContext` already follow.

## Labels

The mint action takes a label, defaulting to something honest like "Claude" rather than
asking the founder to invent one before they have any tokens. A label matters only once
there are several, and the created and last-used dates carry more weight than the name.

## Out of scope

- **Editing your profile.** Name and email come from sign-up; changing them is its own
  change.
- **Admin visibility of everyone's tokens.** Rayyan can query the table. A screen for it is
  not worth building for a community this size.
- **Rotating a token in place.** Revoke and mint is two clicks and has no partially-applied
  state.
- **Rate limiting minting.** A founder spamming their own token list harms only themselves.

## Testing

Per this project's constraints, `vitest.config.ts` runs only `**/__tests__/**/*.test.ts`, so
pages and server actions are verified by hand. What is genuinely unit-testable is the
command string — building it is a pure function of a base URL and a token, and it belongs in
`lib/mcp/connect.ts` with tests, because a wrong command is the single most likely thing to
make onboarding fail silently.

The manual pass: mint a token and confirm it appears once and only once; reload and confirm
it is gone from the page but present in the list; paste the command and confirm `whoami`
returns your name; revoke it and confirm the same token then 401s.
