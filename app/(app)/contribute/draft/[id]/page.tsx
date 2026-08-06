import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { getJtbdList, PLAYBOOK_SELECT, mapPlaybookRow } from '@/lib/retrieval/jtbd'
import { PlaybookForm } from '@/components/PlaybookForm'
import type { FormValues } from '@/lib/form-values'

/**
 * Loads one draft into the normal contribution form so a founder can finish
 * it. playbooks' own RLS SELECT policy is `status = 'published'`, so a
 * needs_review row — including the caller's own draft — is invisible under
 * the request-scoped client; the service client reads it, and the ownership
 * check right after is what stands in for RLS, same rule as
 * updateDraftPlaybook and discardDraft. A draft that is missing or not the
 * caller's reads as a plain "not found", never a redirect — a redirect to
 * the list would leak that the id exists.
 */
export default async function DraftPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createServerClient()

  const { data: { user } } = await supabase.auth.getUser()
  // app/(app)/layout.tsx already redirects a signed-out visitor before this
  // page renders — this is defensive, so `user.id` below is never read off
  // a null value.
  if (!user) redirect('/sign-in')

  const { data: row } = await createServiceClient()
    .from('playbooks')
    .select(PLAYBOOK_SELECT)
    .eq('id', id)
    .maybeSingle()
  if (!row) notFound()

  // Checked on the raw row, before mapPlaybookRow: `created_by` is not part
  // of the app-facing Playbook type (it exists to gate access, not to be
  // rendered), so it is read here as a narrow, explicit cast rather than
  // added to that shared type for one caller.
  const ownership = row as unknown as { status: string; created_by: string | null }
  if (ownership.status !== 'needs_review' || ownership.created_by !== user.id) notFound()

  const draft = mapPlaybookRow(row)

  let jtbds
  try {
    jtbds = await getJtbdList(supabase)
  } catch {
    return (
      <main className="mx-auto max-w-2xl p-8">
        <p className="text-[var(--ink-muted)]">
          Could not load the category list right now, so this draft can&apos;t be edited yet. Try
          again in a moment.
        </p>
      </main>
    )
  }
  const categories = jtbds.map((j) => ({ id: j.id, title: j.title }))

  // The playbooks table has no assets_raw column — assets are stored
  // structured (url, label, kind) once extractAssets has parsed them.
  // Rejoining them into one string is the best available prefill for the
  // form's freeform textarea; re-saving re-derives the structured rows from
  // whatever the founder leaves in it.
  const assetsText = draft.assets
    .map((a) => a.url ?? a.label ?? '')
    .filter(Boolean)
    .join('\n')

  const initial: FormValues = {
    jtbd_id: draft.jtbd_id,
    one_sentence: draft.one_sentence,
    what_we_tried: draft.what_we_tried ?? '',
    use_when: draft.use_when ?? '',
    do_not_use_when: draft.do_not_use_when ?? '',
    desired_outcome: draft.desired_outcome ?? '',
    progress_signals: draft.progress_signals ?? '',
    inputs_required: draft.inputs_required ?? '',
    outputs_produced: draft.outputs_produced ?? '',
    what_worked: draft.what_worked ?? '',
    what_did_not_work: draft.what_did_not_work ?? '',
    evidence: draft.evidence ?? '',
    confidence: draft.confidence ?? '',
    customization: draft.customization ?? '',
    open_questions: draft.open_questions ?? '',
    assets: assetsText,
    motions: draft.motions,
  }

  return (
    <main className="mx-auto max-w-2xl p-8">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-5xl font-semibold">Finish this draft</h1>
          <p className="mt-3 text-[var(--ink-muted)]">
            Clear any <code>[NEED …]</code> markers left below and pick a confidence level to
            publish it. Leave one in place and it stays in your review list instead.
          </p>
        </div>
        <Link href="/contribute" className="text-sm underline">
          ← Back to your drafts
        </Link>
      </header>

      <section
        className="rounded-lg border p-6"
        style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
      >
        <PlaybookForm categories={categories} initial={initial} draftId={draft.id} />
      </section>
    </main>
  )
}
