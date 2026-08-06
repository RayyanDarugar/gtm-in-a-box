# Splitting `/contribute` — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split `/contribute` into a playbook page, a company context page, and a tools page under one shared header and tab strip — and give company context the "see what's filed, remove one" half it has never had.

**Architecture:** Three routes inside a **route group**, `app/(app)/contribute/(tabs)/`, so the shared layout does not also wrap `/contribute/draft/[id]` — that is a detail view, not a fourth peer. Route groups do not appear in URLs, so `/contribute` keeps its path and every existing link, bookmark and sidebar entry keeps working. Tabs are plain links following `components/ScopeToggle.tsx`, this codebase's existing segmented control.

**Tech Stack:** Next.js 16 (App Router) · React 19 · Tailwind 4 · Supabase · Vitest

**Spec:** `docs/superpowers/specs/2026-08-06-contribute-tabs-design.md`

## Global Constraints

- Tests are Vitest, `environment: 'node'`, and `vitest.config.ts` includes **only** `**/__tests__/**/*.test.ts`. Do not add `.test.tsx` files — they will not run. Pages and components are verified by hand.
- The suite is at **415 passing**. Report the actual number at each task.
- `npx tsc --noEmit` clean and `npm run build` green before every commit, with `/contribute`, `/contribute/context`, `/contribute/tools` and `/contribute/draft/[id]` all in the route list.
- **No migration.** `own_docs on org_context_docs for all to authenticated using (org_id = current_org_id()) with check (org_id = current_org_id())` already covers DELETE. Do not write one.
- Never `git add -A` or `git add .`. The working tree carries unrelated untracked paths (`.claude/`, `supabase/migrations/gtm-in-a-box.code-workspace`).
- Nothing in `lib/ingest/` may import from `next/*` or `react`. This plan does not touch it; do not break it.

## File Structure

**Create:**
- `components/ContributeTabs.tsx` — the tab strip
- `app/(app)/contribute/(tabs)/layout.tsx` — shared header and tabs
- `app/(app)/contribute/(tabs)/page.tsx` — the playbook page
- `app/(app)/contribute/(tabs)/context/page.tsx` — company context
- `app/(app)/contribute/(tabs)/tools/page.tsx` — tool reviews
- `app/(app)/contribute/context/actions.ts` — `deleteContextDoc`

**Modify:**
- `components/IngestPanel.tsx` — takes a fixed `destination`, loses the radio
- `app/(app)/tools/page.tsx` — two links repointed
- `app/(app)/contribute/actions.ts` — `submitToolReview` revalidates the page hosting its form

**Delete:**
- `app/(app)/contribute/page.tsx` — its content moves into the route group

**Unchanged, and must stay that way:** `app/(app)/contribute/draft/[id]/page.tsx` and `components/Sidebar.tsx`. The sidebar's `on()` is already `pathname === href || pathname.startsWith(`${href}/`)`, so all three tabs highlight "Contribute" without an edit.

---

## Task 1: The split

**Files:**
- Create: `components/ContributeTabs.tsx`, `app/(app)/contribute/(tabs)/layout.tsx`, `app/(app)/contribute/(tabs)/page.tsx`, `app/(app)/contribute/(tabs)/context/page.tsx`, `app/(app)/contribute/(tabs)/tools/page.tsx`
- Modify: `components/IngestPanel.tsx`, `app/(app)/tools/page.tsx`, `app/(app)/contribute/actions.ts`
- Delete: `app/(app)/contribute/page.tsx`

**Interfaces:**
- Consumes: everything the current page already uses.
- Produces: `<ContributeTabs />`; `IngestPanel` gains a required `destination: 'play' | 'context'` prop.

**This task is large on purpose.** A page cannot be half-split: the moment the context tab exists it needs an upload that files context, and the moment `IngestPanel` loses its radio the current single page stops being able to file context at all. Doing it in pieces leaves a commit where company context has no home. Everything here lands together, and behaviour is unchanged except location.

- [ ] **Step 1: Read what you are moving**

Read `app/(app)/contribute/page.tsx` end to end before touching anything. It carries five sections and four independent data fetches, each with its own failure handling that exists for a reason:

- `getJtbdList` throws on any error and is wrapped, because an unwrapped throw here is an unhandled HTML 500.
- The drafts query relies on `own_drafts_read` plus explicit `status`/`created_by` filters — the comment above it explains why both are needed.
- `getToolOptions` failing must not take down the rest of the page.
- `myReviewsFailed` is tracked **separately** from `myReviews` staying `{}`, because that empty shape is also the correct result for a founder with no reviews — collapsing them would render a form that looks able to pre-fill an edit but silently cannot.

All four survive the move. Each fetch goes to the page that needs it, and none should be hoisted into the layout — a failure on one tab must not blank another.

- [ ] **Step 2: Write the tab strip**

Create `components/ContributeTabs.tsx`:

```tsx
'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const TABS = [
  { href: '/contribute', label: 'Playbook' },
  { href: '/contribute/context', label: 'Company context' },
  { href: '/contribute/tools', label: 'Tools' },
] as const

/**
 * Plain links, not client state — each tab is a real URL that can be sent to
 * someone, and the page behind it renders on the server like every other
 * data-bearing page here. Follows components/ScopeToggle.tsx, which is the
 * existing segmented control in this codebase.
 */
export function ContributeTabs() {
  const pathname = usePathname()

  return (
    <nav
      aria-label="What you're contributing"
      className="inline-flex gap-0.5 rounded-lg border border-[var(--border)] p-0.5"
      style={{ background: 'var(--surface-muted)' }}
    >
      {TABS.map((tab) => {
        // Exact match, unlike Sidebar's startsWith: '/contribute' is a prefix
        // of the other two, so a startsWith check would light up every tab at
        // once on the context and tools pages.
        const active = pathname === tab.href
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? 'page' : undefined}
            className="rounded-md px-3 py-1 text-sm transition"
            style={
              active
                ? { background: 'var(--surface)', fontWeight: 500 }
                : { color: 'var(--ink-muted)' }
            }
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
```

- [ ] **Step 3: Write the shared layout**

Create `app/(app)/contribute/(tabs)/layout.tsx`:

```tsx
import Link from 'next/link'
import { ContributeTabs } from '@/components/ContributeTabs'

/**
 * Wraps only the three tabbed pages. `/contribute/draft/[id]` sits outside
 * this route group deliberately — it is where a founder finishes one extracted
 * draft, and giving it a tab strip would imply it is a fourth peer rather than
 * a detail view.
 */
export default function ContributeLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-2xl p-8">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-5xl font-semibold">Contribute</h1>
        <Link href="/dashboard" className="text-sm underline">
          ← Back to your library
        </Link>
      </header>
      <div className="mb-8">
        <ContributeTabs />
      </div>
      {children}
    </main>
  )
}
```

The heading drops "a playbook" — it now heads three different things. Each page keeps its own explanatory paragraph beneath the tabs, so the sentence that used to sit under the `h1` moves down into the playbook page rather than disappearing.

**The layout owns the `<main>` wrapper**, so the pages must not render their own. Check each page you write for a leftover `<main className="mx-auto max-w-2xl p-8">` — a nested one would double the padding and the max-width.

- [ ] **Step 4: Narrow `IngestPanel` to a fixed destination**

In `components/IngestPanel.tsx`:

- Delete the `const [destination, setDestination] = useState<Destination>('play')` line and the whole `chooseDestination` function.
- Delete the radio `<fieldset>` entirely.
- Take `destination` as a prop instead — as a **discriminated union**, not two independent fields:

```tsx
type IngestPanelProps =
  | { destination: 'play'; titleBySlug: Record<string, string> }
  | { destination: 'context' }

export function IngestPanel(props: IngestPanelProps) {
  const { destination } = props
  // …
}
```

`titleBySlug` is used at exactly one place — passed to `CandidateList`, which only ever renders on the play branch, because candidates come from extraction. So the context page has no category titles to give and should not have to invent an empty object to satisfy a type.

The union says that precisely: the play page cannot forget `titleBySlug` (compile error), and the context page cannot be asked for something meaningless. Narrow with `props.destination === 'play'` at the one site that reads it, rather than reaching for a non-null assertion.

- Everything else keeps working unchanged, because it already branches on `destination` as a value: the `label` field for context, the `notes` field for play, the endpoint choice, and the two button labels.

What must **not** change: the in-flight ref guard, rendering the server's error text verbatim, treating zero candidates as an ordinary outcome in muted text rather than the red error style, and the `file.size > 0` check that stops a zero-byte file beating typed text. Confirm each still behaves the same after the edit.

- [ ] **Step 5: The playbook page**

Create `app/(app)/contribute/(tabs)/page.tsx` from the current page, keeping the ingest panel, the draft list, the playbook form and the category proposal — and dropping the tools section, the header, and the `<main>` wrapper.

It keeps the `getJtbdList` fetch with its error branch and the drafts query with its comment. Drop `getToolOptions`, `getMyToolReviews`, `myReviewsFailed`, and their imports.

Pass `destination="play"` to `IngestPanel`.

Its error branch no longer renders its own `<main>`, `<h1>` or back-link — the layout supplies those. It returns just the explanatory paragraph.

Move the sentence that used to sit under the `h1` — "Anything you have actually run. Three fields are required…" — to the top of this page, since it describes the playbook form specifically.

- [ ] **Step 6: The tools page**

Create `app/(app)/contribute/(tabs)/tools/page.tsx` from the tools section: the `getToolOptions` fetch with its catch, the `getMyToolReviews` fetch with `myReviewsFailed` tracked separately, the failure notice, and `ToolReviewForm`.

Drop `id="tools"` and `scroll-mt-6` — the anchor existed so `/tools` could deep-link into a long page, and the tab is the destination now.

- [ ] **Step 7: The context page**

Create `app/(app)/contribute/(tabs)/context/page.tsx`. For this task it holds the upload only — `IngestPanel` with `destination="context"` — plus a short paragraph saying what company context is for: it is read on every brief, chat reply and suggestion, so it is worth keeping accurate. Task 2 adds the list and the remove action.

It needs no data fetch of its own — Step 4's discriminated union means `IngestPanel` asks the context branch for nothing but `destination="context"`. Do not fetch the category list here.

- [ ] **Step 8: Repoint the inbound links**

In `app/(app)/tools/page.tsx`, both `<Link href="/contribute#tools">` become `<Link href="/contribute/tools">`.

In `app/(app)/contribute/actions.ts`, `submitToolReview` revalidates `/tools` but not the page hosting its own form, so after a submission `myReviews` is stale until something else refreshes it — an immediate second submission then finds no pre-fill, emits no hidden review id, and is refused by the server guard. Add `revalidatePath('/contribute/tools')`.

Leave `discardDraft`'s `revalidatePath('/contribute')` alone. Drafts live on the playbook page, which keeps that path.

- [ ] **Step 9: Delete the old page**

```bash
git rm "app/(app)/contribute/page.tsx"
```

Then confirm nothing still imports it and that `grep -rn "contribute#tools"` returns nothing.

- [ ] **Step 10: Full suite, typecheck, build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: PASS, unchanged count, and all four routes listed — `/contribute`, `/contribute/context`, `/contribute/tools`, `/contribute/draft/[id]`.

If `/contribute/draft/[id]` is missing, the route group swallowed it and it is inside `(tabs)` by mistake.

- [ ] **Step 11: Commit**

```bash
git add components/ContributeTabs.tsx components/IngestPanel.tsx \
  "app/(app)/contribute/(tabs)" "app/(app)/contribute/page.tsx" \
  "app/(app)/contribute/actions.ts" "app/(app)/tools/page.tsx"
git commit -m "feat: split contribute into playbook, company context and tools

Five sections accumulated on one page, three of them in a single day.
Uploading a transcript, filing company context and rating a tool are three
different jobs that happen to share a verb, and a founder arriving to do one
scrolled past two others.

The tabbed pages sit in a route group so the shared layout does not also wrap
/contribute/draft/[id], which is where you finish one draft rather than a
fourth peer. Tabs are plain links, so each is a real URL and the pages still
render on the server.

IngestPanel takes a fixed destination instead of asking — the page you are on
already answers it, which is the point of splitting by destination."
```

---

## Task 2: Seeing and removing company context

**Files:**
- Create: `app/(app)/contribute/context/actions.ts`
- Modify: `app/(app)/contribute/(tabs)/context/page.tsx`

**Interfaces:**
- Consumes: the context page from Task 1.
- Produces: `deleteContextDoc` server action.

Ingestion made `org_context_docs` writable and nothing else. There is still no way to see what has been filed or remove it — a wrong or stale document is permanent without hand-written SQL, and it is re-sent uncached on every brief, chat turn and suggestions refresh for as long as it exists.

**No migration.** `own_docs` is `for all`, which covers DELETE.

- [ ] **Step 1: Fetch what's filed**

In the context page, query `org_context_docs` for the caller's org: `id`, `label`, `created_at`, and enough of `extracted_text` to show a size or a preview — decide which is more useful to a founder deciding whether to remove something, and say which you chose and why. Do not select the whole text just to count its length if the row is large; `char_length` computed server-side is available.

Order newest first. Follow this page's existing convention of degrading rather than throwing: if the query fails, render a readable line and still show the upload.

- [ ] **Step 2: Write the delete action**

Create `app/(app)/contribute/context/actions.ts` with `deleteContextDoc`. Model it on `discardDraft` in `app/(app)/contribute/actions.ts` — same shape, same error wording style.

Two things it must get right, both already learned in this codebase:

1. **Verify the result.** Under RLS a `DELETE` matching no permitted row returns success with zero rows affected rather than erroring. `deleteOrphanedPlaybook` in `lib/contribute/contributor.ts` exists for exactly this and does `.select('id')` with a row-count check. A bare `.delete()` here reports success for a document that is still there.
2. **Check ownership explicitly.** Confirm the row's `org_id` matches the caller's before deleting, rather than leaning on RLS alone — the same posture the draft pages take. Return the same generic message whether the row is missing or belongs to another org, so the endpoint does not confirm the existence of rows the caller cannot see.

Revalidate `/contribute/context` on success.

- [ ] **Step 3: Render the list**

Each document shows its label — or a plain fallback when it has none, since `label` is nullable — the date it was added, and a remove control.

Removal is destructive and unrecoverable: the extracted text is the only copy in the app, and re-adding means finding the original file again. Require a confirmation rather than deleting on a single click. Follow whatever this codebase already does for a destructive action if there is a precedent; if there is not, a two-step control on the row is enough — do not add a modal library for this.

When there are no documents, say so in a way that explains what the section is for, rather than rendering an empty list.

- [ ] **Step 4: Full suite, typecheck, build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: PASS, unchanged count, all four routes still listed.

- [ ] **Step 5: Commit**

```bash
git add "app/(app)/contribute/context/actions.ts" "app/(app)/contribute/(tabs)/context/page.tsx"
git commit -m "feat: see and remove company context documents

Ingestion made org_context_docs writable and nothing else — no way to see
what had been filed, and no way to remove it. A wrong or stale document was
permanent without hand-written SQL, and it is re-sent uncached on every brief,
chat turn and suggestions refresh for as long as it exists.

No migration: own_docs is already 'for all'. The delete verifies its own row
count, because under RLS a delete matching no permitted row returns success
with zero rows affected rather than erroring."
```

---

## Final verification

- [ ] `npm test` — all green
- [ ] `npx tsc --noEmit` — clean
- [ ] `npm run build` — succeeds, with `/contribute`, `/contribute/context`, `/contribute/tools` **and** `/contribute/draft/[id]` all listed
- [ ] No stale deep links remain:

      ```bash
      grep -rn "contribute#tools" --include="*.ts" --include="*.tsx" app components lib
      ```

      Expected: no output.
- [ ] `IngestPanel` has no radio and no `destination` state left:

      ```bash
      grep -n "setDestination\|chooseDestination\|type=\"radio\"" components/IngestPanel.tsx
      ```

      Expected: no output.
- [ ] Manual pass (Rayyan):
  - each tab reaches its page, highlights only itself, and the sidebar still shows "Contribute" active on all three
  - opening a draft from "needs your review" shows **no** tab strip and no "Contribute" heading
  - the playbook page's upload extracts plays with no radio; the context page's upload files context with no radio
  - a filed document appears on the context page, and removing it takes it off the list
  - after removing one, a new brief no longer reflects it
  - both links on `/tools` land on the tools tab
  - submit a tool review, then immediately select the same tool again — your review pre-fills rather than being refused

## Deliberately not built

- **`ContributeTypeSwitcher`** from the team-collab contribution. It was a client-side playbook/tool switcher for a version of this page that predates the ingest panel, the draft list and the tools section. This supersedes it with routes. It should be struck off the list of things still to port rather than ported.
- **Editing a context document.** Remove and re-upload is enough — the text is extracted from a source file, so editing it in place would mean editing a copy of something that lives elsewhere.
- **Any change to what the three forms do.** This moves them and narrows one component. Validation, submission and the extraction contract are untouched.
