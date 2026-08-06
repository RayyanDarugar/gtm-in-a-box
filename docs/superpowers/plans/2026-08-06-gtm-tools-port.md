# GTM Tools Port — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land Thomas's GTM tool directory — a hive-wide, category-segmented list of tools founders have actually used, with half-star ratings and multiple attributed reviews per tool.

**Architecture:** Nine of his files are new to our tree and land verbatim. Eight collide, and **every one of those is a three-way merge, never a copy** — his snapshot predates ingestion, the team-collab port, and the project-progress work, so copying any of them reverts real features. `supabase/schema.sql` is the sharpest: his version lacks `task_updates`, `chats_created_by_idx`, `project_tasks_unique_job`, and all five of the RLS policies added since.

**Tech Stack:** Next.js 16 (App Router) · React 19 · Tailwind 4 · Supabase (RLS) · Zod 4 · Vitest

**Source tree:** `/Users/rayyandarugar/Coding Projects/thomas-handoff-2026-08-05/gtm-tools-changes/` — **outside the repo on purpose**, because `tsconfig.json` includes `**/*.tsx` and leaving it inside breaks `tsc`. Do not move it back.

**His manifest:** `.../gtm-tools-changes/session-notes/` — useful for intent, not authoritative on our tree.

## Global Constraints

- Tests are Vitest, `environment: 'node'`, and `vitest.config.ts` includes **only** `**/__tests__/**/*.test.ts`. Do not add `.test.tsx` files — they will not run. Logic that needs testing goes in `lib/`; React components stay thin and are verified by hand.
- The suite is at **382 passing** at the start of this plan. Report the actual number at each task.
- `npx tsc --noEmit` clean and `npm run build` green before every commit.
- Migrations are written, **never applied**. Rayyan applies them by hand. Do not run the `supabase` CLI or connect to a database.
- Every migration is also mirrored into `supabase/schema.sql`, **without** any `drop policy if exists` lines — that file builds a fresh database.
- Nothing in `lib/ingest/` may import from `next/*` or `react`. This port does not touch `lib/ingest/`, but do not break it.
- Never `git add -A` or `git add .`. The working tree carries unrelated untracked paths (`.claude/`, `supabase/migrations/gtm-in-a-box.code-workspace`).

## Two decisions already made — do not re-open

**1. We already fixed `contributors.email`, independently and identically.** Thomas's session found that `resolveContributorId` never wrote `contributors.email`, so the Hive directory's "reach out" link was dead. So did ours, during the team-collab port. The two fixes converged: his `resolveContributorId` signature is **byte-identical** to ours, down to the `email: string | null` parameter and the `select('id, email')`. Consequences:

- **Do not port `lib/contribute/contributor.ts`.** Ours is a strict superset — it also holds `needsEmailBackfill` and `deleteOrphanedPlaybook`. His adds nothing.
- **Do not port his `contribute_contributor_update` policy.** It is functionally identical to our `own_contributor_update` (same `using`, same `with check`), which already exists in `supabase/migrations/2026-08-05-contributor-email.sql`. Applying both would create two redundant permissive policies.
- `submitToolReview` calls `resolveContributorId` with the signature ours already has, so it works unchanged.

**2. His `/contribute` restructure is additive and composes with ours.** His page appends a `<section id="tools">` after the category-proposal section. Ours added `IngestPanel` and `DraftList` *before* the playbook form. Both fit on one page. Take his section, keep our page.

## File Structure

**Create (verbatim from his tree, nothing of ours to merge with):**
- `lib/tools/categories.ts`
- `lib/contribute/tool-form.ts`, `lib/contribute/__tests__/tool-form.test.ts`
- `lib/retrieval/tools.ts`, `lib/retrieval/__tests__/tools.test.ts`
- `components/StarRating.tsx`, `components/ToolCard.tsx`, `components/ToolReviewForm.tsx`
- `app/(app)/tools/page.tsx`
- `supabase/migrations/2026-08-05-tool-reviews.sql` — **his, minus the contributor policy**

**Modify (three-way merge — take the intent, never the file):**
- `supabase/schema.sql` — append the two tables, two indexes, three tool policies
- `lib/types.ts` — `Tool`, `ToolReview`, `ToolWithReviews`
- `lib/retrieval/shell.ts` — `ShellNav` gains `toolCategories`
- `app/(app)/layout.tsx` — degraded-nav fallback gains `toolCategories: []`
- `app/(app)/contribute/actions.ts` — add `submitToolReview` only
- `app/(app)/contribute/page.tsx` — add the tools section only
- `components/Sidebar.tsx` — add the GTM Tools group
- `components/icons.tsx` — add `ToolsIcon`

**Deliberately not ported:** `lib/contribute/contributor.ts` and the `contribute_contributor_update` policy. See above.

---

## Task 1: Schema, types, and the category list

**Files:**
- Create: `supabase/migrations/2026-08-05-tool-reviews.sql`, `lib/tools/categories.ts`
- Modify: `supabase/schema.sql`, `lib/types.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `tools` and `tool_reviews` tables; `TOOL_CATEGORY_OPTIONS`, `RATING_OPTIONS`, `formatRatingLabel` from `lib/tools/categories.ts`; `Tool`, `ToolReview`, `ToolWithReviews` from `lib/types.ts`.

- [ ] **Step 1: Write the migration**

Copy `.../gtm-tools-changes/supabase/migrations/2026-08-05-tool-reviews.sql` to `supabase/migrations/`, then **delete the `contribute_contributor_update` policy from it** along with the comment above it. Everything else — both tables, both indexes, and the `contribute_tool`, `contribute_tool_delete`, and `contribute_tool_review` policies — stays as he wrote it.

That policy is removed because `supabase/migrations/2026-08-05-contributor-email.sql` already creates `own_contributor_update` with identical `using` and `with check` clauses. Two permissive policies granting the same thing is not a bug, but it is a maintenance trap: a future reader tightening one would not know to tighten the other.

Read the rest of his SQL before committing rather than trusting it — in particular check that the half-star rating constraint does what the manifest claims (rejects `4.3`, accepts `4.5`) and that `tool_reviews` has a uniqueness rule that stops one person reviewing the same tool twice, or deliberately does not. Report what you found.

- [ ] **Step 2: Mirror into `schema.sql`**

Append the two tables, their indexes, `alter table … enable row level security`, and the three tool policies to `supabase/schema.sql`, placing each beside the things it belongs with — tables with tables, policies with the other contribute policies — rather than all at the end.

Omit the `contribute_contributor_update` policy here too, and omit any `drop policy if exists` lines.

**Do not copy his `supabase/schema.sql`.** It predates `task_updates`, `chats_created_by_idx`, `project_tasks_unique_job`, `own_drafts_read`, `contribute_playbook_update`, `contribute_playbook_motions_delete`, `contribute_assets_delete`, and `own_contributor_update`. Copying it silently reverts the project-progress feature, the team-collab port, and all of ingestion's RLS.

- [ ] **Step 3: Add the category list**

Copy `.../gtm-tools-changes/lib/tools/categories.ts` verbatim. Read it first and confirm its only imports are from our tree or none at all; if it imports something that does not exist, stop and report.

- [ ] **Step 4: Add the types**

In `lib/types.ts`, add `Tool`, `ToolReview`, and `ToolWithReviews` from his version. Match the file's existing style — read how `Playbook` and `Org` are declared and follow it.

Do not copy his `lib/types.ts`. Diff it against ours first and take only the three additions; ours has changed since his snapshot.

- [ ] **Step 5: Full suite, typecheck, build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: PASS, unchanged count (this task adds no tests), no type errors.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/2026-08-05-tool-reviews.sql supabase/schema.sql \
  lib/tools/categories.ts lib/types.ts
git commit -m "feat: schema for the GTM tool directory

Tools and their reviews are global like contributors and playbooks, not
org-scoped: the point of the directory is founders across companies sharing
what they have actually used.

Thomas's migration also carried an update policy on contributors, for the
email backfill his session found. Ours already has one — own_contributor_update,
same using and with check — so his is dropped rather than applied twice."
```

**Note for the operator:** `supabase/migrations/2026-08-05-tool-reviews.sql` must be applied by Rayyan before anything in this feature works. Flag it as soon as the file exists.

---

## Task 2: Form parsing and retrieval

**Files:**
- Create: `lib/contribute/tool-form.ts`, `lib/contribute/__tests__/tool-form.test.ts`, `lib/retrieval/tools.ts`, `lib/retrieval/__tests__/tools.test.ts`

**Interfaces:**
- Consumes: `TOOL_CATEGORY_OPTIONS` (Task 1); `Tool`, `ToolReview`, `ToolWithReviews` (Task 1).
- Produces: `parseToolReviewForm`, `prepareNewTool`, `prepareToolReview` from `lib/contribute/tool-form.ts`; `getToolCategoryCounts`, `getToolDirectory`, `getToolOptions`, plus the pure `groupToolCategoryCounts`, `buildToolDirectory`, `mapToolRow` from `lib/retrieval/tools.ts`.

All four files are new to our tree, so they land verbatim. This is the task with real test coverage — his manifest claims 17 tests over the form and 11 over retrieval.

- [ ] **Step 1: Copy the four files verbatim**

From `.../gtm-tools-changes/`:
- `lib/contribute/tool-form.ts`
- `lib/contribute/__tests__/tool-form.test.ts`
- `lib/retrieval/tools.ts`
- `lib/retrieval/__tests__/tools.test.ts`

**Before copying each, read it and confirm every import resolves against our tree.** The ones to watch: `@/lib/types` must export what he imports (Task 1 added `Tool`, `ToolReview`, `ToolWithReviews`), and `@/lib/tools/categories` must export what he uses. If an import does not resolve, stop and report NEEDS_CONTEXT rather than stubbing it.

- [ ] **Step 2: Run the new tests**

Run: `npx vitest run lib/contribute/__tests__/tool-form.test.ts lib/retrieval/__tests__/tools.test.ts`
Expected: PASS. Report the count. If it differs from the 28 his manifest claims, say so — a silently smaller number means a test file did not land or was skipped.

These tests came with the implementation rather than before it, so there is no RED step to capture. **Do not fabricate one.** Instead, satisfy yourself that at least the rating validation is a real guard: confirm a test exists asserting a value off the half-star grid is rejected, and say which test it is. If none exists, add one — that constraint is the whole reason the form validates rather than trusting the select.

- [ ] **Step 3: Full suite, typecheck, build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: PASS. Suite should be 382 plus the new tests.

- [ ] **Step 4: Commit**

```bash
git add lib/contribute/tool-form.ts lib/contribute/__tests__/tool-form.test.ts \
  lib/retrieval/tools.ts lib/retrieval/__tests__/tools.test.ts
git commit -m "feat: parse and read GTM tool reviews

Ported from Thomas's contribution. Mirrors the playbook-form pattern:
parse to a validated shape, prepare rows separately, and keep the pure
grouping and mapping helpers testable apart from the queries."
```

---

## Task 3: Submitting a review

**Files:**
- Modify: `app/(app)/contribute/actions.ts`

**Interfaces:**
- Consumes: `parseToolReviewForm`, `prepareNewTool`, `prepareToolReview` (Task 2); `resolveContributorId` from `lib/contribute/contributor.ts` (already ours).
- Produces: `submitToolReview` server action.

- [ ] **Step 1: Take only `submitToolReview`**

His `app/(app)/contribute/actions.ts` is 311 lines against our 434, from a baseline before ingestion added `updateDraftPlaybook` and `discardDraft` and before the team-collab port moved `resolveContributorId` out. **Do not copy his file.**

Copy the `submitToolReview` function alone — it begins at roughly line 211 of his version — and append it to ours, along with any imports it needs that we do not already have. Add those to the existing import statements rather than creating duplicates.

Read our file first to see the house shape for a server action: `submitPlaybook` is the closest sibling. Then read his function and confirm:

- it calls `resolveContributorId` with the four-argument signature ours has — `(supabase, userId, displayName, email)`. His session and ours converged on this independently, so it should match exactly; if it does not, stop and report rather than adapting either side.
- it resolves an existing tool by normalized name even when the submitter chose "add a new tool", so two people adding the same tool do not create duplicates.
- it rolls back a tool it just created if the review insert then fails.

That rollback is the part to check hardest. Our codebase has a documented trap here: under RLS a `DELETE` matching no row the caller may delete **returns success with zero rows affected rather than erroring**, so a rollback must inspect its result. `deleteOrphanedPlaybook` in `lib/contribute/contributor.ts` exists for exactly this and does `.select('id')` with a row-count check. If his rollback is a bare `.delete()`, **it is wrong in the same way ours was**, and you should fix it to inspect the result — reusing `deleteOrphanedPlaybook`'s pattern, or the helper itself if it fits. Say in your report which you found and what you did.

- [ ] **Step 2: Typecheck and build**

Run: `npx tsc --noEmit && npm run build`
Expected: no errors.

- [ ] **Step 3: Run the full suite**

Run: `npm test`
Expected: PASS, unchanged from Task 2. This task adds no tests — a server action is not unit-testable under this project's setup, which is why the logic it calls lives in `lib/` and is tested there.

- [ ] **Step 4: Commit**

```bash
git add "app/(app)/contribute/actions.ts"
git commit -m "feat: submit a GTM tool review

Reuses an existing tool by normalized name even when the submitter picked
'add a tool that isn't listed', so two people adding the same tool do not
create two rows. A tool created for a review that then fails to insert is
rolled back."
```

---

## Task 4: The display components

**Files:**
- Create: `components/StarRating.tsx`, `components/ToolCard.tsx`, `components/ToolReviewForm.tsx`

**Interfaces:**
- Consumes: `submitToolReview` (Task 3); `TOOL_CATEGORY_OPTIONS`, `RATING_OPTIONS`, `formatRatingLabel` (Task 1); `ToolWithReviews` (Task 1).
- Produces: no new exports beyond the three components.

`StarRating` and `ToolCard` are new to our tree and land verbatim. **`ToolReviewForm` does not** — see Step 3. **No component tests in this task** — `.test.tsx` does not run here.

**Why `ToolReviewForm` is no longer a verbatim copy.** Task 1 added `unique (tool_id, created_by)`, so one person has one review per tool, and Task 3 handles a second submission by upserting — updating the review that already exists. Thomas wrote this form before that constraint existed, so it always submits a blank form.

That combination loses data. An upsert writes every column in its payload, and a field left blank parses to `null`, so a founder who reviewed Notion in March with detailed notes, then in August changes only the rating, has their earlier `good_for`, `bad_for` and `tips_and_tricks` silently set to `null` — and is told the review is live.

The fix is the form, not the action: if the submit is an edit, the form must be showing what is being edited. Rayyan ruled for pre-fill over refusing the second submission, because a review gets more useful after longer use of a tool, and that is exactly when someone revises one.

- [ ] **Step 1: Copy the two display components verbatim**

From `.../gtm-tools-changes/components/`: `StarRating.tsx` and `ToolCard.tsx`.

Read each before copying and confirm every import resolves. `ToolCard` renders `StarRating` and a `mailto:` link to the reviewer's email. If any import does not resolve, stop and report.

- [ ] **Step 2: Add a query for the caller's own reviews**

In `lib/retrieval/tools.ts`, add a function returning the signed-in user's existing reviews keyed by `tool_id` — the shape the form needs to decide whether a given tool is an edit.

Follow the file's existing split: the query is a thin async wrapper, and any shaping worth testing goes in a pure helper beside `groupToolCategoryCounts` and `buildToolDirectory`, with a test in `lib/retrieval/__tests__/tools.test.ts`. If the shaping is a one-line `Object.fromEntries`, that is not worth a helper or a test — say so in your report rather than manufacturing one.

Scope it to the caller: `created_by = <their id>`. Do not fetch everyone's reviews and filter client-side — that ships other people's review text to the browser for no reason.

- [ ] **Step 3: Port `ToolReviewForm` with pre-fill**

Start from `.../gtm-tools-changes/components/ToolReviewForm.tsx` — its structure, its field set, and its submit path through `submitToolReview` are all correct and should survive. Add to it:

- a prop carrying the caller's existing reviews keyed by tool id
- when the selected tool is one they have already reviewed, the rating and the four text fields default to what they wrote
- a visible statement that they are editing rather than adding, naming the tool. A founder must never submit an edit believing they are adding a second opinion
- when they select a tool they have not reviewed, the fields return to blank

The precedence rule already used elsewhere in this codebase applies: an echoed failed submission wins over the stored row, so a validation error does not discard what they just typed. `components/CompanySettingsForm.tsx` shows the pattern — read it and match it.

Keep the existing "+ Add a tool that isn't listed" branch working unchanged; a brand-new tool has no existing review by definition.

- [ ] **Step 4: Check they match the house style**

Read `components/PlaybookForm.tsx` and confirm these use the same conventions — the CSS-variable palette (`var(--surface)`, `var(--ink-muted)`, `var(--border)`), the mono display font, `useActionState` for the form. They were written against this codebase so they should. Note any divergence in your report rather than silently reformatting.

- [ ] **Step 5: Typecheck and build**

Run: `npx tsc --noEmit && npm run build`
Expected: no errors.

- [ ] **Step 6: Run the full suite**

Run: `npm test`
Expected: PASS. Unchanged unless Step 2 added a helper test — report the actual number.

- [ ] **Step 7: Commit**

```bash
git add components/StarRating.tsx components/ToolCard.tsx components/ToolReviewForm.tsx \
  lib/retrieval/tools.ts lib/retrieval/__tests__/tools.test.ts
git commit -m "feat: star rating, tool card, and the tool review form

StarRating is a CSS-clipped overlay rather than five glyphs, so it renders a
partial fill for an average like 4.3. Rating input is a plain select of the ten
half-star values, matching the rest of this app's plain-form style."
```

---

## Task 5: The directory page and navigation

**Files:**
- Create: `app/(app)/tools/page.tsx`
- Modify: `lib/retrieval/shell.ts`, `app/(app)/layout.tsx`, `components/Sidebar.tsx`, `components/icons.tsx`, `app/(app)/contribute/page.tsx`

**Interfaces:**
- Consumes: everything from Tasks 1–4.
- Produces: the `/tools` route; `ShellNav.toolCategories`.

- [ ] **Step 1: Add the page**

Copy `.../gtm-tools-changes/app/(app)/tools/page.tsx` verbatim. Every category renders as its own anchored section (`#category-name`, matching what the sidebar links to), and **empty categories are shown with a prompt to add the first tool rather than hidden** — that is deliberate, because the nine categories are a fixed closed list with no proposal flow, so a hidden one would look like it does not exist.

- [ ] **Step 2: Add the icon**

In `components/icons.tsx`, add `ToolsIcon` from his version. Diff first and take only that addition — do not copy the file.

- [ ] **Step 3: Extend `ShellNav`**

In `lib/retrieval/shell.ts`, add `toolCategories` to the `ShellNav` type and to `getShellNav`'s batch, taking the shape from his version. Diff against ours first: our `shell.ts` has changed since his snapshot, so merge the addition rather than copying.

- [ ] **Step 4: Fix the degraded-nav fallback**

`app/(app)/layout.tsx` builds a fallback `ShellNav` literal for when the query fails. Adding a field to the type breaks that literal, so add `toolCategories: []` to it. Without this the build fails — which is the point of the fallback existing.

- [ ] **Step 5: Add the sidebar group**

In `components/Sidebar.tsx`, add the GTM Tools group at the bottom: one row per category, all nine always, linking to `/tools#<category>`, with the same accent-dot and count treatment as the existing GTM Library bands. Take the markup from his version and merge it into ours — diff first, ours has changed.

All nine render even at zero, for the same reason empty sections show on the page.

- [ ] **Step 6: Add the tools section to `/contribute`**

Our `/contribute` page now opens with `IngestPanel` and `DraftList`, then `PlaybookForm`, then `CategoryProposalForm`. His adds a `<section id="tools" className="mt-12 scroll-mt-6">` holding `ToolReviewForm` after the category section.

Take that section and append it to ours in the same position — last. Add the `getToolOptions` fetch to our page's data loading, and **degrade gracefully**: if that query fails, the tool form still renders, just without existing options to pick from. His version does this; preserve it.

Do not restructure or reorder our existing sections. The `id="tools"` and `scroll-mt-6` matter — the `/tools` page deep-links here.

- [ ] **Step 7: Full suite, typecheck, build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: PASS, and `/tools` in the build's route list.

- [ ] **Step 8: Commit**

```bash
git add "app/(app)/tools/page.tsx" components/icons.tsx components/Sidebar.tsx \
  lib/retrieval/shell.ts "app/(app)/layout.tsx" "app/(app)/contribute/page.tsx"
git commit -m "feat: the GTM tools directory and its navigation

All nine categories render everywhere, including at zero. They are a fixed
closed list with no proposal flow, so hiding an empty one would make it look
like the category does not exist rather than that nobody has added to it yet.

The contribute page gains a tools section alongside the playbook form and the
ingest panel rather than replacing either."
```

---

## Final verification

- [ ] `npm test` — all green
- [ ] `npx tsc --noEmit` — clean
- [ ] `npm run build` — succeeds, with `/tools` listed
- [ ] Nothing of ours was reverted. Every one of these must still be present in `supabase/schema.sql`:

      ```bash
      grep -c "task_updates\|chats_created_by_idx\|project_tasks_unique_job\|own_drafts_read\|contribute_playbook_update\|contribute_playbook_motions_delete\|contribute_assets_delete\|own_contributor_update" supabase/schema.sql
      ```

      Expected: 8 or more. A lower number means his `schema.sql` was copied over ours.
- [ ] Exactly one contributors update policy exists — `own_contributor_update`, not also `contribute_contributor_update`:

      ```bash
      grep -c "on contributors for update" supabase/schema.sql supabase/migrations/*.sql
      ```

- [ ] `lib/contribute/contributor.ts` still exports `needsEmailBackfill`, `resolveContributorId`, and `deleteOrphanedPlaybook` — his subset did not overwrite ours
- [ ] Ingestion still works: `/api/ingest/extract`, `/api/ingest/save`, `/api/ingest/context`, and `/contribute/draft/[id]` all still in the route list
- [ ] Confirm with Rayyan that `supabase/migrations/2026-08-05-tool-reviews.sql` has been applied
- [ ] Manual pass (Rayyan): the sidebar shows nine GTM Tools rows including empty ones; `/tools` renders each as an anchored section; adding a review for a tool that is already listed adds to its profile rather than creating a duplicate; a new tool appears in its category; the reviewer's name and `mailto:` link show on the review; a half-star average renders as a partial fill

## Still blocked after this

Three files from the team-collab contribution were held back because they depended on this feature. Once this lands they can be revisited — but they are **not** part of this plan, because our `/contribute` has changed enough since that they need their own look:

- `components/ContributeTypeSwitcher.tsx` — a client-side playbook/tool switcher for `/contribute`. Our page now carries the ingest panel, the draft list, the playbook form, the category proposal form, and the tools section. Whether a switcher is still the right shape, or whether the page simply has five sections, is a design question rather than a port.
- team-collab's `components/Sidebar.tsx` — its only unported change was defaulting the GTM Tools group to collapsed. That group exists after this plan, so the change becomes portable.
- team-collab's `app/(app)/contribute/page.tsx` — superseded. Do not port it; take the switcher decision above instead.
