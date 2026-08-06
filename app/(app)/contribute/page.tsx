import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { getJtbdList, type JtbdSummary } from '@/lib/retrieval/jtbd'
import { getMyToolReviews, getToolOptions, type MyToolReview, type ToolOption } from '@/lib/retrieval/tools'
import { PlaybookForm } from '@/components/PlaybookForm'
import { CategoryProposalForm } from '@/components/CategoryProposalForm'
import { IngestPanel } from '@/components/IngestPanel'
import { DraftList, type DraftRow } from '@/components/DraftList'
import { ToolReviewForm } from '@/components/ToolReviewForm'

// assets ( label ) is joined in alongside the playbook's own columns because
// a marker can survive extraction into a real asset row: extractAssets turns
// a placeholder left in the "Assets" textarea into a doc-kind asset whose
// label is that literal text. updateDraftPlaybook checks for exactly this —
// see its freeText array — so DraftList's count has to see the same rows or
// the two disagree about whether a draft is actually ready to publish.
const DRAFT_COLUMNS =
  'id, jtbd_id, one_sentence, what_we_tried, use_when, do_not_use_when, desired_outcome, ' +
  'progress_signals, inputs_required, outputs_produced, what_worked, what_did_not_work, ' +
  'evidence, customization, open_questions, assets ( label )'

export default async function ContributePage() {
  const supabase = await createServerClient()

  // getJtbdList throws on any query error. An unwrapped call here would
  // surface as an unhandled HTML 500 — render a readable failure instead.
  let jtbds: JtbdSummary[]
  try {
    jtbds = await getJtbdList(supabase)
  } catch {
    return (
      <main className="mx-auto max-w-2xl p-8">
        <h1 className="text-5xl font-semibold">Contribute a playbook</h1>
        <p className="mt-8 text-[var(--ink-muted)]">
          Could not load the category list right now, so the form can&apos;t be filled in yet.
          Try again in a moment.
        </p>
        <Link href="/dashboard" className="mt-6 inline-block text-sm underline">
          ← Back to your library
        </Link>
      </main>
    )
  }

  const categories = jtbds.map((j) => ({ id: j.id, title: j.title }))
  const titleBySlug: Record<string, string> = {}
  const titleById: Record<string, string> = {}
  for (const j of jtbds) {
    titleBySlug[j.slug] = j.title
    titleById[j.id] = j.title
  }

  // own_drafts_read (see 2026-08-06-ingest-drafts-rls.sql) is what makes a
  // needs_review row visible to this request-scoped client at all — kb_read
  // alone would return nothing here. The explicit filters below are still
  // both needed: without eq('status', 'needs_review'), the two policies
  // together (own drafts, plus every published playbook) would also pull in
  // the whole published library, not just this founder's drafts.
  const { data: { user } } = await supabase.auth.getUser()
  let drafts: DraftRow[] = []
  if (user) {
    const { data } = await supabase
      .from('playbooks')
      .select(DRAFT_COLUMNS)
      .eq('created_by', user.id)
      .eq('status', 'needs_review')
      .order('created_at', { ascending: false })
    drafts = (data ?? []) as unknown as DraftRow[]
  }

  // A failing tool-list query must not take down the rest of the page — the
  // ingest panel, draft list, and playbook/category forms above have nothing
  // to do with it.
  let tools: ToolOption[] = []
  try {
    tools = await getToolOptions(supabase)
  } catch {
    // The tool form still renders; its picker just offers "add a new tool" only.
  }

  let myReviews: Record<string, MyToolReview | undefined> = {}
  // Tracked separately from `myReviews` staying `{}`, because that same
  // empty shape is also the correct, successful result for a founder with no
  // reviews yet — collapsing "the query failed" into it would render a form
  // that looks fully able to pre-fill an edit but silently isn't. See the
  // notice rendered next to ToolReviewForm below.
  let myReviewsFailed = false
  if (user) {
    try {
      myReviews = await getMyToolReviews(supabase, user.id)
    } catch {
      myReviewsFailed = true
    }
  }

  return (
    <main className="mx-auto max-w-2xl p-8">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-5xl font-semibold">Contribute a playbook</h1>
          <p className="mt-3 text-[var(--ink-muted)]">
            Anything you have actually run. Three fields are required — the category, the
            one-sentence summary, and the story. The rest make it more useful to the next founder.
          </p>
        </div>
        <Link href="/dashboard" className="text-sm underline">
          ← Back to your library
        </Link>
      </header>

      <section className="mb-12">
        <h2 className="mb-1 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
          Have a transcript or a doc instead?
        </h2>
        <p className="mb-5 text-[var(--ink-muted)]">
          Upload it and we&apos;ll draft the playbook for you to check over, instead of you
          filling in the form below by hand.
        </p>
        <div
          className="rounded-lg border p-6"
          style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
        >
          <IngestPanel titleBySlug={titleBySlug} />
        </div>
      </section>

      <DraftList drafts={drafts} titleById={titleById} />

      <section
        className="rounded-lg border p-6"
        style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
      >
        <PlaybookForm categories={categories} />
      </section>

      <section className="mt-12">
        <h2 className="mb-1 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
          Propose a new category
        </h2>
        <p className="mb-5 text-[var(--ink-muted)]">
          Nothing in the library fits what you ran? Tell the owner what is missing.
        </p>
        <div
          className="rounded-lg border p-6"
          style={{ borderColor: 'var(--border)' }}
        >
          <CategoryProposalForm />
        </div>
      </section>

      <section id="tools" className="mt-12 scroll-mt-6">
        <h2 className="mb-1 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
          Contribute a tool
        </h2>
        <p className="mb-5 text-[var(--ink-muted)]">
          Used something worth knowing about? Rate it, or add your take to a tool that&apos;s
          already in the directory.
        </p>
        <div
          className="rounded-lg border p-6"
          style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
        >
          {myReviewsFailed && (
            <p className="mb-5 text-sm text-[var(--ink-muted)]">
              Could not load your existing reviews right now, so this form can&apos;t tell which
              tools you&apos;ve already reviewed or fill in what you wrote. Refresh the page
              before editing one — reviewing a tool you&apos;ve already reviewed will otherwise be
              refused rather than risk overwriting it blank.
            </p>
          )}
          <ToolReviewForm tools={tools} myReviews={myReviews} />
        </div>
      </section>
    </main>
  )
}
