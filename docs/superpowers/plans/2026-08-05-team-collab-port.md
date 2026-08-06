# Team Collaboration Port — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land the parts of Thomas's "team collaboration" contribution that do not depend on the undelivered GTM-tools feature, plus the `contributors.email` bug his session surfaced.

**Architecture:** Thomas's files are full-file snapshots taken from a baseline that is not our `main`, so this is a port, not a copy. New files that reference nothing of ours are taken verbatim from his tree. Files that already exist in `main` get the *intent* of his change applied surgically to our current version — `lib/retrieval/projects.ts` is the sharp edge here: his copy is 91 lines behind and would delete `ProjectDetail`, `ProjectTaskDetail`, and `TaskUpdate` if copied wholesale.

**Tech Stack:** Next.js 16 (App Router) · React 19 · Tailwind 4 · Supabase (RLS) · Zod 4 · Vitest

**Source tree:** Thomas's contribution lives at `/Users/rayyandarugar/Coding Projects/thomas-handoff-2026-08-05/team-collab-changes/`. It is **outside** the repo on purpose — `tsconfig.json` includes `**/*.tsx`, so leaving it inside broke `tsc`. Do not move it back in. Read from it; never copy a file into the repo without checking it against our current version first.

**Manifest:** `/Users/rayyandarugar/Coding Projects/thomas-handoff-2026-08-05/team-collab-changes/session-notes/team-collab-changes.md`

## Global Constraints

- Tests are Vitest, `environment: 'node'`, and `vitest.config.ts` includes **only** `**/__tests__/**/*.test.ts`. Do not add `.test.tsx` files — they will not run. Logic that needs testing goes in `lib/`; React components stay thin and are verified manually.
- The suite is at **315 passing** at the start of this plan. Report the actual count at each task rather than assuming.
- `npx tsc --noEmit` must be clean and `npm run build` must succeed before **every** commit.
- Migrations are **never** applied by an implementer. Write the `.sql` file; Rayyan applies it by hand in the Supabase SQL editor. Do not run the `supabase` CLI, connect to a database, or attempt live verification.
- Every migration this repo ships also gets appended to `supabase/schema.sql`, so a fresh database stays in sync. That is this repo's existing convention — follow it.
- New migrations use `if not exists` / `if not exists`-equivalent guards so a re-run is harmless.
- Never `git add -A` or `git add .`. The working tree carries unrelated untracked paths (`.claude/`, `supabase/migrations/gtm-in-a-box.code-workspace`). Stage only the files each task's `git add` line names.
- **Do not port anything that touches the GTM-tools feature.** `app/(app)/contribute/page.tsx`, `components/Sidebar.tsx`, and `components/ContributeTypeSwitcher.tsx` are deliberately excluded — they import `@/lib/retrieval/tools` and `@/components/ToolReviewForm`, which do not exist. They land when Thomas sends the real tools bundle.

## File Structure

**Create:**
- `supabase/migrations/2026-08-05-contributor-email.sql` — `update` policy on `contributors`
- `supabase/migrations/2026-08-05-team-collab.sql` — `chats.created_by`
- `lib/contribute/__tests__/contributor.test.ts` — tests for the backfill decision
- `lib/view-scope.ts`, `lib/__tests__/view-scope.test.ts`
- `components/ScopeToggle.tsx`
- `app/(app)/team/page.tsx`, `app/(app)/team/actions.ts`
- `components/CompanySettingsForm.tsx`, `components/InviteCodeBox.tsx`

**Modify:**
- `app/(app)/contribute/actions.ts` — `resolveContributorId` sets and backfills email
- `supabase/schema.sql` — append both migrations' DDL
- `app/api/chat/route.ts` — set `created_by` on insert
- `lib/retrieval/projects.ts` — `getProjects` gains an `opts.createdBy` filter
- `app/(app)/chats/page.tsx`, `app/(app)/projects/page.tsx` — scope filtering + toggle
- `lib/org-profile.ts`, `lib/__tests__/org-profile.test.ts` — `parseCompanySettings`
- `components/AccountMenu.tsx` — Team link

**Excluded (needs the tools bundle):** `app/(app)/contribute/page.tsx`, `components/Sidebar.tsx`, `components/ContributeTypeSwitcher.tsx`

---

## Task 1: contributors.email

**Files:**
- Create: `supabase/migrations/2026-08-05-contributor-email.sql`, `lib/contribute/__tests__/contributor.test.ts`
- Modify: `app/(app)/contribute/actions.ts`, `supabase/schema.sql`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `needsEmailBackfill(existing: { email: string | null }, email: string | null): boolean` from `lib/contribute/contributor.ts`.

**Background — this is a real bug in `main`, not something Thomas's feature introduced.** `contributors.email` exists in the schema and is selected by `lib/retrieval/hive.ts` and `lib/retrieval/jtbd.ts`, but `resolveContributorId` in `app/(app)/contribute/actions.ts` inserts only `{ name, normalized_name, profile_id }`. Every app-created contributor therefore has a null email and the Hive directory's "reach out to them" path has never worked for them.

**Scope note:** Thomas's tools session extracted `resolveContributorId` into `lib/contribute/contributor.ts` so tool-review submission could share it. We are not porting tools, so there is only one consumer — **do not extract the whole function**. Only the pure decision helper moves to `lib/`, because it is the part worth testing. When the tools bundle lands, extraction happens then.

- [ ] **Step 1: Write the failing test**

Create `lib/contribute/__tests__/contributor.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { needsEmailBackfill } from '@/lib/contribute/contributor'

describe('needsEmailBackfill', () => {
  it('backfills a contributor row created before email was recorded', () => {
    expect(needsEmailBackfill({ email: null }, 'founder@example.com')).toBe(true)
  })

  it('does not touch a row that already has an email', () => {
    expect(needsEmailBackfill({ email: 'old@example.com' }, 'new@example.com')).toBe(false)
  })

  // The row is the contributor's identity across the whole hive. An empty
  // string is the shape a bad import leaves behind, and it is just as broken
  // for a mailto: link as null is.
  it('treats an empty string as missing', () => {
    expect(needsEmailBackfill({ email: '' }, 'founder@example.com')).toBe(true)
  })

  it('treats a whitespace-only email as missing', () => {
    expect(needsEmailBackfill({ email: '   ' }, 'founder@example.com')).toBe(true)
  })

  // Supabase's user.email is typed as optional. Writing null over null is a
  // pointless round-trip to the database.
  it('is false when we have no email to write', () => {
    expect(needsEmailBackfill({ email: null }, null)).toBe(false)
    expect(needsEmailBackfill({ email: null }, undefined as unknown as null)).toBe(false)
    expect(needsEmailBackfill({ email: null }, '  ')).toBe(false)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/contribute/__tests__/contributor.test.ts`
Expected: FAIL — cannot resolve `@/lib/contribute/contributor`.

- [ ] **Step 3: Write the helper**

Create `lib/contribute/contributor.ts`:

```ts
/**
 * Whether an existing `contributors` row should have its email written.
 *
 * `contributors.email` is what the Hive directory renders as the "reach out
 * to them" link, but `resolveContributorId` never set it, so every row the
 * app created carries null. Rather than a one-off migration that could only
 * fix rows existing at the time, the value is backfilled the next time its
 * owner contributes — which is also the only moment we know their email.
 *
 * Never overwrites an email that is already there: an imported row's address
 * came from the source sheet and is more authoritative than the auth session,
 * which can differ if someone signs up with a second address.
 */
export function needsEmailBackfill(
  existing: { email: string | null },
  email: string | null,
): boolean {
  if (!email?.trim()) return false
  return !existing.email?.trim()
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/contribute/__tests__/contributor.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Write the migration**

Create `supabase/migrations/2026-08-05-contributor-email.sql`:

```sql
-- resolveContributorId never wrote contributors.email, so the Hive directory's
-- "reach out to them" link has been dead for every contributor the app created
-- (imported rows carry an address from the source sheet). The app now sets it
-- on insert and backfills it on the owner's next contribution — which needs an
-- update policy, since contributors previously allowed only select and insert.
drop policy if exists own_contributor_update on contributors;

create policy own_contributor_update on contributors for update to authenticated
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid());
```

The `using` clause restricts the rows a caller may update to their own contributor row; the `with check` clause stops them rewriting `profile_id` to point at somebody else's. Both are required — `using` alone would let a caller reassign the row away from themselves.

- [ ] **Step 6: Append the same policy to `schema.sql`**

In `supabase/schema.sql`, immediately after the existing `contribute_contributor` policy (search for `create policy contribute_contributor on contributors for insert to authenticated`), add:

```sql

create policy own_contributor_update on contributors for update to authenticated
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid());
```

Do **not** include the `drop policy if exists` line here — `schema.sql` builds a fresh database, where there is nothing to drop.

- [ ] **Step 7: Wire `resolveContributorId`**

In `app/(app)/contribute/actions.ts`, add to the imports:

```ts
import { needsEmailBackfill } from '@/lib/contribute/contributor'
```

Change the signature to take an email, and select `email` alongside `id` so the backfill can be decided. Replace:

```ts
async function resolveContributorId(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  userId: string,
  displayName: string,
): Promise<string | null> {
  const { data: existing } = await supabase
    .from('contributors')
    .select('id')
    .eq('profile_id', userId)
    .maybeSingle()
  if (existing) return existing.id as string
```

with:

```ts
async function resolveContributorId(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  userId: string,
  displayName: string,
  email: string | null,
): Promise<string | null> {
  const { data: existing } = await supabase
    .from('contributors')
    .select('id, email')
    .eq('profile_id', userId)
    .maybeSingle()
  if (existing) {
    // Best-effort: a contributor row that predates email being recorded gets
    // it filled in on its owner's next contribution. A failure here must not
    // fail the contribution itself — the playbook is what the founder came to
    // submit, and an unreachable contributor is the status quo, not a regression.
    const trimmedEmail = email?.trim()
    if (trimmedEmail && needsEmailBackfill({ email: (existing.email as string | null) ?? null }, trimmedEmail)) {
      await supabase
        .from('contributors')
        .update({ email: trimmedEmail })
        .eq('id', existing.id as string)
    }
    return existing.id as string
  }
```

Then in the same function, add `email` to the insert. Replace:

```ts
    .insert({
      name: displayName.trim(),
      normalized_name: `${normalized}#${userId}`,
      profile_id: userId,
    })
```

with:

```ts
    .insert({
      name: displayName.trim(),
      normalized_name: `${normalized}#${userId}`,
      profile_id: userId,
      email: email?.trim() || null,
    })
```

- [ ] **Step 8: Pass the email at the call site**

Still in `app/(app)/contribute/actions.ts`, find the single call (around line 152):

```ts
    const contributorId = await resolveContributorId(supabase, user.id, displayName)
```

and change it to:

```ts
    const contributorId = await resolveContributorId(supabase, user.id, displayName, user.email ?? null)
```

`user` here is the Supabase auth user already in scope in that function. Confirm that before editing — if it is named differently, match the surrounding code rather than introducing a new lookup.

- [ ] **Step 9: Run the full suite, typecheck, and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: PASS, no type errors, build succeeds. Suite should be 315 + 5 = 320; report the actual number.

- [ ] **Step 10: Commit**

```bash
git add lib/contribute/contributor.ts lib/contribute/__tests__/contributor.test.ts \
  "app/(app)/contribute/actions.ts" supabase/schema.sql \
  supabase/migrations/2026-08-05-contributor-email.sql
git commit -m "fix: record contributor email so the hive directory can reach people

contributors.email is selected by the hive directory and the JTBD page and
rendered as the way to reach a contributor, but resolveContributorId only ever
inserted name, normalized_name and profile_id — so every contributor the app
created was unreachable. Set on insert, and backfilled on the owner's next
contribution for rows that predate this, which needs an update policy the
table did not have.

Found by Thomas while building GTM tool reviews, which reuse the same
contributors identity table."
```

**Note for the operator:** `supabase/migrations/2026-08-05-contributor-email.sql` must be applied by Rayyan in the Supabase SQL editor. The backfill is a no-op until it is — the update will be silently rejected by RLS. Flag it as soon as the file exists.

---

## Task 2: Scope foundation — Mine vs Company

**Files:**
- Create: `lib/view-scope.ts`, `lib/__tests__/view-scope.test.ts`, `components/ScopeToggle.tsx`, `supabase/migrations/2026-08-05-team-collab.sql`
- Modify: `app/api/chat/route.ts`, `lib/retrieval/projects.ts`, `app/(app)/chats/page.tsx`, `app/(app)/projects/page.tsx`, `supabase/schema.sql`

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: `type ViewScope = 'mine' | 'company'` and `resolveScope(raw: string | string[] | undefined): ViewScope` from `lib/view-scope.ts`; `<ScopeToggle basePath scope />` from `components/ScopeToggle.tsx`; `getProjects(db, opts?: { createdBy?: string })` from `lib/retrieval/projects.ts`.

- [ ] **Step 1: Write the failing test**

Create `lib/__tests__/view-scope.test.ts` — this is Thomas's test, taken verbatim:

```ts
import { describe, expect, it } from 'vitest'
import { resolveScope } from '@/lib/view-scope'

describe('resolveScope', () => {
  it('resolves the literal "mine"', () => {
    expect(resolveScope('mine')).toBe('mine')
  })

  it('falls back to company for anything else', () => {
    expect(resolveScope(undefined)).toBe('company')
    expect(resolveScope('company')).toBe('company')
    expect(resolveScope('Mine')).toBe('company')
    expect(resolveScope(['mine'])).toBe('company')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/__tests__/view-scope.test.ts`
Expected: FAIL — cannot resolve `@/lib/view-scope`.

- [ ] **Step 3: Write the resolver**

Create `lib/view-scope.ts`:

```ts
export type ViewScope = 'mine' | 'company'

/** The only two valid values a `?scope=` query param can resolve to. Anything
 *  else (missing, mistyped, an old bookmarked link) falls back to the
 *  org-wide view, which is what these pages showed before this toggle existed. */
export function resolveScope(raw: string | string[] | undefined): ViewScope {
  return raw === 'mine' ? 'mine' : 'company'
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/__tests__/view-scope.test.ts`
Expected: PASS, 2 tests.

- [ ] **Step 5: Add the toggle component**

Create `components/ScopeToggle.tsx` by copying, **verbatim and unmodified**, the file at:

`/Users/rayyandarugar/Coding Projects/thomas-handoff-2026-08-05/team-collab-changes/components/ScopeToggle.tsx`

It is a self-contained server component whose only import from our tree is `type { ViewScope } from '@/lib/view-scope'`, which Step 3 just created. Read it before copying and confirm that is still true; if it imports anything else, stop and report rather than pulling in a dependency this task did not plan for.

- [ ] **Step 6: Write the migration**

Create `supabase/migrations/2026-08-05-team-collab.sql`:

```sql
-- Team collaboration: let a chat be attributed to the profile that started
-- it, the same way projects already carry created_by. Nullable and
-- unbackfilled on purpose — existing chats predate this column, and NULL
-- correctly falls out of "mine" while still showing up in the org-wide view.
alter table chats add column if not exists created_by uuid references profiles(id) on delete set null;
create index if not exists chats_created_by_idx on chats (created_by);
```

This is Thomas's migration with `if not exists` added to both statements, so a re-run is harmless.

- [ ] **Step 7: Append the column to `schema.sql`**

In `supabase/schema.sql`, find `create table chats (` and add `created_by` to the table definition, matching the surrounding column formatting. Then add its index next to the other `chats` indexes. Match the file's existing style — read the `projects` table's `created_by` column and index first and mirror exactly how that one is written, since this column is deliberately the same shape.

- [ ] **Step 8: Set `created_by` when a chat is created**

In `app/api/chat/route.ts`, find the chat insert (around line 47) and add `created_by`:

```ts
      .insert({ org_id: org.id, title: question.slice(0, 80), created_by: user.id })
```

`user` is already in scope at that point. Confirm before editing.

- [ ] **Step 9: Add the `createdBy` filter to `getProjects`**

In `lib/retrieval/projects.ts`. **Do not copy Thomas's version of this file** — his copy is 91 lines behind ours and does not contain `ProjectDetail`, `ProjectTaskDetail`, `TaskUpdate`, or `getProjectDetail`. Copying it would delete the project-detail and progress-log feature.

Apply only this change. Replace:

```ts
export async function getProjects(db: SupabaseClient): Promise<ProjectWithTasks[]> {
  const { data: projects, error } = await db
    .from('projects')
    .select('*')
    .order('created_at', { ascending: false })
```

with:

```ts
export async function getProjects(
  db: SupabaseClient,
  opts: { createdBy?: string } = {},
): Promise<ProjectWithTasks[]> {
  let query = db.from('projects').select('*').order('created_at', { ascending: false })
  if (opts.createdBy) query = query.eq('created_by', opts.createdBy)
  const { data: projects, error } = await query
```

Everything below that line in the function is unchanged. `opts` defaults to `{}`, so the existing single-argument call sites keep working.

- [ ] **Step 10: Scope the chats page**

In `app/(app)/chats/page.tsx`, add to the imports:

```tsx
import { ScopeToggle } from '@/components/ScopeToggle'
import { resolveScope } from '@/lib/view-scope'
```

Replace the component signature and query. Currently:

```tsx
export default async function ChatsPage() {
```

becomes:

```tsx
export default async function ChatsPage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string }>
}) {
  const scope = resolveScope((await searchParams).scope)
```

Then replace the query — currently:

```tsx
  const { data: chats, error } = await supabase
```

with a builder that can take the filter, adding the user lookup above it:

```tsx
  const { data: { user } } = await supabase.auth.getUser()

  let query = supabase
```

and after the existing `.order(...)` line that ends the query chain, add:

```tsx
  if (scope === 'mine' && user) query = query.eq('created_by', user.id)

  const { data: chats, error } = await query
```

Render the toggle above the list, immediately inside the page's main content wrapper:

```tsx
      <div className="mb-6">
        <ScopeToggle basePath="/chats" scope={scope} />
      </div>
```

And make the empty state scope-aware. Replace:

```tsx
          No chats yet. Ask something from any screen using the chat button.
```

with:

```tsx
          {scope === 'mine'
            ? 'You have not started a chat yet. Ask something from any screen using the chat button.'
            : 'No chats yet. Ask something from any screen using the chat button.'}
```

Read `/Users/rayyandarugar/Coding Projects/thomas-handoff-2026-08-05/team-collab-changes/app/(app)/chats/page.tsx` alongside ours to confirm placement — that file is the intended end state for this page, and ours differs from it only by these changes.

- [ ] **Step 11: Scope the projects page**

In `app/(app)/projects/page.tsx`, the same shape. Add the imports:

```tsx
import { ScopeToggle } from '@/components/ScopeToggle'
import { resolveScope } from '@/lib/view-scope'
```

Replace:

```tsx
export default async function ProjectsPage() {
```

with:

```tsx
export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string }>
}) {
  const scope = resolveScope((await searchParams).scope)
```

Add the user lookup before the `getProjects` call, then replace:

```tsx
    projects = await getProjects(supabase)
```

with:

```tsx
    projects = await getProjects(supabase, scope === 'mine' && user ? { createdBy: user.id } : {})
```

Add the toggle in the same position as the chats page:

```tsx
      <div className="mb-6">
        <ScopeToggle basePath="/projects" scope={scope} />
      </div>
```

And the scope-aware empty state. Replace:

```tsx
          No projects yet. Start one from a goal and we will suggest where to begin.
```

with:

```tsx
          {scope === 'mine'
            ? 'You have not started a project yet. Start one from a goal and we will suggest where to begin.'
            : 'No projects yet. Start one from a goal and we will suggest where to begin.'}
```

- [ ] **Step 12: Run the full suite, typecheck, and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: PASS, no type errors, build succeeds. Suite gains 2 tests over Task 1's total; report the actual number.

- [ ] **Step 13: Commit**

```bash
git add lib/view-scope.ts lib/__tests__/view-scope.test.ts components/ScopeToggle.tsx \
  supabase/migrations/2026-08-05-team-collab.sql supabase/schema.sql \
  app/api/chat/route.ts lib/retrieval/projects.ts \
  "app/(app)/chats/page.tsx" "app/(app)/projects/page.tsx"
git commit -m "feat: toggle chats and projects between the whole company and just mine

Every list in the app showed the whole org with no way to narrow it, which
stops being useful the moment a second founder joins. Scope is a query param
resolved server-side rather than client state, so filtering happens in the
same render pass as every other data page here.

Projects already carried created_by; chats had no owner at all, so this adds
the column. Nullable and unbackfilled — a chat from before it exists falls out
of Mine and still appears in Company.

Ported from Thomas's team-collab contribution."
```

**Note for the operator:** `supabase/migrations/2026-08-05-team-collab.sql` must be applied by Rayyan. Until it is, the `created_by` insert in `app/api/chat/route.ts` will fail with an unknown-column error and chat creation will break. Flag this the moment the file exists — this migration is not optional the way Task 1's is.

---

## Task 3: The /team page

**Files:**
- Create: `app/(app)/team/page.tsx`, `app/(app)/team/actions.ts`, `components/CompanySettingsForm.tsx`, `components/InviteCodeBox.tsx`
- Modify: `lib/org-profile.ts`, `lib/__tests__/org-profile.test.ts`, `components/AccountMenu.tsx`

**Interfaces:**
- Consumes: nothing from Tasks 1 or 2.
- Produces: `parseCompanySettings(form: FormData): CompanySettingsInput` and `type CompanySettingsInput = OnboardingInput & { name: string }` from `lib/org-profile.ts`; `updateCompany` server action and `type CompanySettingsState` from `app/(app)/team/actions.ts`.

**Background:** Joining an org by invite code already worked at sign-up (`app/(auth)/actions.ts` looks the org up with a service-role client before `auth.signUp`). What was missing is any way to *see* the code, the members, or edit the company profile after onboarding. There is deliberately no admin role — `own_org_update` in `schema.sql` has never been gated to an owner, and `/team` says so in its own copy.

- [ ] **Step 1: Write the failing test**

Append to `lib/__tests__/org-profile.test.ts` — Thomas's tests, verbatim. Adjust the existing `import { parseOnboarding } from '@/lib/org-profile'` line to include `parseCompanySettings` rather than adding a second import statement:

```ts
describe('parseCompanySettings', () => {
  it('carries every onboarding field plus a trimmed name', () => {
    const parsed = parseCompanySettings(
      fd([
        ['name', '  Acme Inc  '],
        ['description', 'LLM observability'],
        ['target_motions', 'plg-self-serve'],
      ]),
    )
    expect(parsed.name).toBe('Acme Inc')
    expect(parsed.description).toBe('LLM observability')
    expect(parsed.target_motions).toEqual(['plg-self-serve'])
  })

  it('returns an empty string, not null, for a missing name', () => {
    expect(parseCompanySettings(fd([])).name).toBe('')
  })
})
```

`fd` is the existing helper in that file. Read it first and confirm its signature matches the calls above; if it differs, adapt the calls to the real helper and say so in your report.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/__tests__/org-profile.test.ts`
Expected: FAIL — `parseCompanySettings` is not exported.

- [ ] **Step 3: Add the parser**

In `lib/org-profile.ts`, after the existing `parseOnboarding` function, add:

```ts
export type CompanySettingsInput = OnboardingInput & { name: string }

/** Same fields as onboarding, plus the company name — editable any time from
 *  `/team`, unlike onboarding which only runs once at sign-up. `name`
 *  comes back trimmed but unvalidated; the caller rejects it empty. */
export function parseCompanySettings(form: FormData): CompanySettingsInput {
  return { name: text(form, 'name') ?? '', ...parseOnboarding(form) }
}
```

`text` and `OnboardingInput` already exist in that file. Confirm both before editing.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/__tests__/org-profile.test.ts`
Expected: PASS.

- [ ] **Step 5: Add the server action**

Create `app/(app)/team/actions.ts` by copying, **verbatim and unmodified**, the file at:

`/Users/rayyandarugar/Coding Projects/thomas-handoff-2026-08-05/team-collab-changes/app/(app)/team/actions.ts`

Its imports are `next/cache`, `@/lib/supabase/server`, `@/lib/org-profile` (Step 3), and `@/lib/form-values` — all of which exist. Read it before copying and confirm.

- [ ] **Step 6: Add the two components**

Create these two by copying **verbatim and unmodified** from Thomas's tree:

- `components/InviteCodeBox.tsx` ← `/Users/rayyandarugar/Coding Projects/thomas-handoff-2026-08-05/team-collab-changes/components/InviteCodeBox.tsx`
- `components/CompanySettingsForm.tsx` ← `/Users/rayyandarugar/Coding Projects/thomas-handoff-2026-08-05/team-collab-changes/components/CompanySettingsForm.tsx`

`CompanySettingsForm` imports `COMPANY_TYPES`, `MOTIONS`, `STAGES`, and `type Org` from `@/lib/types`, plus `checkedValues` and `defaultValueOf` from `@/lib/form-values`, and `updateCompany` from Step 5. All exist. Read the file before copying and confirm every import resolves; if one does not, stop and report rather than inventing a substitute.

- [ ] **Step 7: Add the page**

Create `app/(app)/team/page.tsx` by copying, **verbatim and unmodified**, the file at:

`/Users/rayyandarugar/Coding Projects/thomas-handoff-2026-08-05/team-collab-changes/app/(app)/team/page.tsx`

It reads `profiles` filtered by `org_id`, which the existing `own_profile` RLS policy (`using (org_id = current_org_id())`) already permits for every member of the org — so the member list genuinely shows teammates, not just the caller. It also reads `org.invite_code`, which exists on the `orgs` table.

- [ ] **Step 8: Add the Team link to the account menu**

In `components/AccountMenu.tsx`, the dropdown is currently a `<form action={signOut}>` that contains only the sign-out button. It now holds two actions, so the form becomes a plain wrapper with the form nested inside it. Add to the imports:

```tsx
import Link from 'next/link'
```

Replace:

```tsx
        <form
          action={signOut}
          className="absolute bottom-full left-3 right-3 mb-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1 shadow-lg"
        >
          <button
            type="submit"
            className="w-full rounded px-3 py-2 text-left text-sm hover:bg-[var(--surface-muted)]"
          >
            Sign out
          </button>
        </form>
```

with:

```tsx
        <div className="absolute bottom-full left-3 right-3 mb-2 flex flex-col gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1 shadow-lg">
          <Link
            href="/team"
            onClick={() => setOpen(false)}
            className="rounded px-3 py-2 text-left text-sm hover:bg-[var(--surface-muted)]"
          >
            Team
          </Link>
          <form action={signOut}>
            <button
              type="submit"
              className="w-full rounded px-3 py-2 text-left text-sm hover:bg-[var(--surface-muted)]"
            >
              Sign out
            </button>
          </form>
        </div>
```

`setOpen` is the existing state setter in that component. Confirm its name before editing.

- [ ] **Step 9: Run the full suite, typecheck, and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: PASS, no type errors, build succeeds — including the new `/team` route in the build output. Suite gains 2 tests over Task 2's total; report the actual number.

- [ ] **Step 10: Commit**

```bash
git add lib/org-profile.ts lib/__tests__/org-profile.test.ts \
  "app/(app)/team/page.tsx" "app/(app)/team/actions.ts" \
  components/CompanySettingsForm.tsx components/InviteCodeBox.tsx \
  components/AccountMenu.tsx
git commit -m "feat: a team page with members, the invite code, and company settings

Joining an org by invite code already worked at sign-up, but the code was
generated and then never shown anywhere, and the company profile was writable
only during onboarding. Both are now reachable from the account menu.

No admin role, matching own_org_update in schema.sql, which has never been
gated to an owner — any teammate can invite someone or correct the profile.
The edit form reuses the onboarding parser plus a required name, so the two
cannot drift.

Ported from Thomas's team-collab contribution."
```

---

## Final verification

- [ ] `npm test` — all green
- [ ] `npx tsc --noEmit` — clean
- [ ] `npm run build` — succeeds, and lists the `/team` route
- [ ] No reference to the unported tools feature leaked in:

      ```bash
      grep -rn "ToolReviewForm\|retrieval/tools\|ContributeTypeSwitcher\|toolCategories" \
        --include="*.ts" --include="*.tsx" lib app components
      ```

      Expected: no output.
- [ ] Both migrations exist and neither has been applied by an implementer:
      `supabase/migrations/2026-08-05-contributor-email.sql`,
      `supabase/migrations/2026-08-05-team-collab.sql`
- [ ] Confirm with Rayyan that both migrations have been applied, then verify live that `chats.created_by` exists and that a contributor row can be updated by its owner
- [ ] Manual pass (Rayyan): open the account menu → Team; the member list shows everyone in the org; the invite code copies; editing the company name saves and updates the sidebar. On `/chats` and `/projects`, the Company/Mine toggle filters and the empty-state copy changes with it. Start a new chat and confirm it appears under Mine.

## Deliberately not ported

- `app/(app)/contribute/page.tsx`, `components/Sidebar.tsx`, `components/ContributeTypeSwitcher.tsx` — these depend on the GTM-tools feature, which was never delivered. `components/Sidebar.tsx` additionally reads `nav.toolCategories`, which `ShellNav` does not define.
- Everything in Thomas's `Tools/` folder — that tree is the saved-playbooks / UI-design session, already merged into `main` at `66943ab`, and `main` is ahead of it (it carries the `69000e7` idempotent-bookmark fix that Thomas's copy predates). The one thing his copy has that ours lacks is a `savedAt` field on saved playbooks, which nothing currently displays.
