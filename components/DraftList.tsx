'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { discardDraft, type ActionState } from '@/app/(app)/contribute/actions'

/** One of the caller's own needs_review playbooks, as loaded by
 *  ContributePage — just enough to render a summary card and count how many
 *  places still carry an extraction marker, including its assets. */
export interface DraftRow {
  id: string
  jtbd_id: string
  one_sentence: string
  what_we_tried: string | null
  use_when: string | null
  do_not_use_when: string | null
  desired_outcome: string | null
  progress_signals: string | null
  inputs_required: string | null
  outputs_produced: string | null
  what_worked: string | null
  what_did_not_work: string | null
  evidence: string | null
  customization: string | null
  open_questions: string | null
  /** A marker left in the draft page's "Assets" textarea survives
   *  extractAssets as a real asset row, label holding the literal text — see
   *  updateDraftPlaybook's freeText array, which checks the same thing on
   *  the submitted form. ContributePage joins this in for exactly that
   *  reason. */
  assets: { label: string | null }[]
}

/**
 * How many places in a draft still carry the extraction placeholder — the
 * same real-world question updateDraftPlaybook asks with its own freeText
 * array (app/(app)/contribute/actions.ts): is there a marker anywhere the
 * founder can see and edit. Thirteen playbook columns plus every asset's
 * label, because a marker that only ever lived in the "Assets" textarea
 * still round-trips onto the form (the draft page rejoins asset rows back
 * into that field) and is exactly as publish-blocking as one anywhere else.
 * Mirrors CandidateList's own markerCount — same marker, same "count, don't
 * just flag" — but over a saved playbook row and its assets rather than a
 * freshly extracted candidate.
 *
 * These two checks drifted apart once already, when assets_raw was dropped
 * from updateDraftPlaybook's side to make it match a DraftRow that could not
 * yet see asset labels — a draft would read "0 fields need you" here and
 * then quietly publish with a literal "[NEED …]" string as a real asset. The
 * fix was to give this list the same visibility, not to lower the other
 * side. If either list changes, change both.
 */
function markerCount(draft: DraftRow): number {
  const fields = [
    draft.one_sentence,
    draft.what_we_tried,
    draft.use_when,
    draft.do_not_use_when,
    draft.desired_outcome,
    draft.progress_signals,
    draft.inputs_required,
    draft.outputs_produced,
    draft.what_worked,
    draft.what_did_not_work,
    draft.evidence,
    draft.customization,
    draft.open_questions,
    ...draft.assets.map((a) => a.label),
  ]
  return fields.filter((v) => typeof v === 'string' && /\[NEED\b/i.test(v)).length
}

function DiscardButton({ draftId }: { draftId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(discardDraft, {})
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="draft_id" value={draftId} />
      <button
        type="submit"
        disabled={pending}
        className="font-[family-name:var(--font-space-mono)] text-xs underline disabled:opacity-50"
      >
        {pending ? 'Discarding…' : 'Discard'}
      </button>
      {state.error && <span className="text-xs text-red-600">{state.error}</span>}
    </form>
  )
}

/**
 * The caller's own drafts, awaiting review before they can publish. Renders
 * nothing at all when there are none — an empty "Needs your review (0)"
 * panel is noise on a page someone opened to write a playbook.
 */
export function DraftList({
  drafts,
  titleById,
}: {
  drafts: DraftRow[]
  titleById: Record<string, string>
}) {
  if (drafts.length === 0) return null

  return (
    <section className="mb-12">
      <h2 className="mb-1 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
        Needs your review ({drafts.length})
      </h2>
      <p className="mb-5 text-[var(--ink-muted)]">
        Saved from an upload. Open one to fill in the rest, or discard it if it isn&apos;t worth
        keeping.
      </p>
      <ul className="flex flex-col gap-3">
        {drafts.map((d) => {
          const markers = markerCount(d)
          return (
            <li
              key={d.id}
              className="flex items-start justify-between gap-3 rounded-lg border p-4"
              style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
            >
              <Link href={`/contribute/draft/${d.id}`} className="flex flex-col gap-1">
                <span className="font-semibold underline">
                  {d.one_sentence || 'Untitled draft'}
                </span>
                <span className="text-sm text-[var(--ink-muted)]">
                  {titleById[d.jtbd_id] ?? 'Uncategorized'}
                </span>
                {markers > 0 && (
                  <span className="font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
                    {markers} field{markers === 1 ? '' : 's'} need{markers === 1 ? 's' : ''} you
                  </span>
                )}
              </Link>
              <DiscardButton draftId={d.id} />
            </li>
          )
        })}
      </ul>
    </section>
  )
}
