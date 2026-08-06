# Splitting `/contribute` into three pages

**Goal:** `/contribute` accumulated five sections in a single day. Split it into a playbook page, a company context page, and a tools page, sharing one header and a tab strip.

**Status:** design approved 2026-08-06, not yet planned or built.

---

## The problem

`/contribute` currently renders, in order: the ingest panel, the draft list, the playbook form, the category proposal form, and the tool review form. Three of those five arrived today — ingestion contributed the panel and the draft list, the tools port contributed the review form.

They are not variations on one task. Uploading a transcript to extract plays, filing a document about your company, and rating a tool you used are three different jobs that happen to share a verb. A founder arriving to do one of them scrolls past two others.

## Three routes, one shared header

- `/contribute` — the playbook page. Stays at this path, so the sidebar link, the "← Back to your library" trail, and any existing bookmark keep working.
- `/contribute/context` — company context.
- `/contribute/tools` — tool reviews.

The tab strip is **plain links**, styled after `components/ScopeToggle.tsx`, which is this codebase's existing segmented control. No client state, no hydration cost, and each tab is a real URL that can be sent to someone. The active tab is decided from `usePathname`, the same way `Sidebar` already does it.

### The layout must not wrap the draft editor

`/contribute/draft/[id]` already exists — it is where a founder finishes an extracted draft. A plain `layout.tsx` at `app/(app)/contribute/` would wrap that page too, giving a focused edit screen a "Contribute" heading and a tab strip that implies it is one of three peers. It is not; it is a detail view.

So the three tabbed pages go inside a **route group** — `app/(app)/contribute/(tabs)/` — with the layout there, and `draft/[id]` stays outside it. Route groups do not appear in the URL, so `/contribute`, `/contribute/context` and `/contribute/tools` are unaffected.

### What lands where

| Route | Contents |
|---|---|
| `/contribute` | upload a transcript → "needs your review" → the playbook form → propose a category |
| `/contribute/context` | upload a document → what is currently filed, with remove |
| `/contribute/tools` | review a tool |

The category proposal stays with the playbook form. It is the escape hatch for "the category I need isn't in the dropdown", and that is the moment you feel it. It makes the playbook page the heaviest of the three at four sections, but every one of them is about filing a play.

## `IngestPanel` loses its radio

Today the panel asks what the document is — "a play I ran" or "context about my company" — and posts to `/api/ingest/extract` or `/api/ingest/context` accordingly. Once the pages are split, the URL already answers that question.

The panel takes a fixed `destination` instead: `"play"` on the playbook page, `"context"` on the context page. The radio and the destination state come out. Everything else stays — the in-flight ref guard, rendering the server's error text verbatim, treating zero candidates as an ordinary outcome rather than an error, and the `file.size > 0` check that keeps a zero-byte file from beating typed text.

This is a narrowing, not a rewrite. Both destinations already exist and are already tested at the route level; the component stops choosing between them.

## The context page closes a real gap

Ingestion made `org_context_docs` writable and nothing else. There is still no way to see what has been filed, and no way to remove it — a wrong or stale document is permanent without hand-written SQL, and it is re-sent uncached on every brief, chat turn and suggestions refresh for as long as it exists.

So the context page lists what is filed — label and date — and lets you remove one.

**No migration is needed.** `own_docs on org_context_docs for all to authenticated using (org_id = current_org_id()) with check (org_id = current_org_id())` already covers DELETE. This wants a server action and a confirmation, not a policy.

Two things the delete must get right, both learned on this codebase already:

- **Verify the result.** Under RLS a `DELETE` matching no permitted row returns success with zero rows affected rather than erroring. `deleteOrphanedPlaybook` in `lib/contribute/contributor.ts` exists for exactly this and inspects `.select('id')`. A bare `.delete()` here would report success for a document that is still there.
- **Scope by org, and check it explicitly.** RLS is the backstop, not the only gate — the same posture the draft pages take.

## Inbound links that move with it

- `app/(app)/tools/page.tsx` links to `/contribute#tools` in two places. Both become `/contribute/tools`, and the `id="tools"` / `scroll-mt-6` anchor on the section stops being needed.
- **`submitToolReview` should revalidate the page hosting its own form, and currently revalidates neither.** It revalidates `/tools` only. That is a small pre-existing gap rather than something the split creates: after submitting, the form's `myReviews` prop is stale until something else refreshes the page, so an immediate second submission finds no pre-fill, emits no hidden review id, and is refused by the server guard — safe, but confusing. Add `/contribute/tools` while moving the form there.
- **`discardDraft`'s `revalidatePath('/contribute')` stays as it is.** Drafts live on the playbook page, which keeps that path.
- **The sidebar needs no change.** `Sidebar`'s `on()` is `pathname === href || pathname.startsWith(`${href}/`)`, so all three tabs already highlight "Contribute".

## Out of scope

- **`ContributeTypeSwitcher`** from the team-collab contribution. It was a client-side playbook/tool switcher for a version of this page that predates the ingest panel, the draft list and the tools section. This design supersedes it — routes rather than client state. It should be deleted from the handoff tree's list of things still to port rather than ported.
- Any change to what the three forms themselves do. This moves them and narrows one component; it does not touch validation, submission, or the extraction contract.
- Editing a context document. Remove and re-upload is enough — the text is extracted from a source file, so editing it in place would mean editing a copy of something that lives elsewhere.

## Testing

Per this project's constraints, `vitest.config.ts` runs only `**/__tests__/**/*.test.ts`, so pages and components are verified by hand. What is genuinely testable here is thin: the tab strip's active-state resolution is a pure function of a pathname and belongs in `lib/` with a test if it is more than a one-liner.

The manual pass is the real verification: each tab reaches its page and highlights correctly, the draft editor does **not** show the tab strip, the playbook page's upload extracts plays with no radio, the context page's upload files context with no radio, a filed document appears in the list and can be removed, and `/tools`' two links land on the tools tab.
