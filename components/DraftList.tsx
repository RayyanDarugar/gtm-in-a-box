'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { discardDraft, type ActionState } from '@/app/(app)/contribute/actions'

/** One of the caller's own needs_review playbooks, as loaded by
 *  ContributePage — just enough to render a summary card and count how many
 *  fields still carry an extraction marker. */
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
}

/**
 * How many of a draft's free-text fields still carry the extraction
 * placeholder. Mirrors CandidateList's own markerCount — same marker, same
 * "count, don't just flag" — but over a saved playbook row's columns rather
 * than a freshly extracted candidate.
 *
 * These thirteen names must match updateDraftPlaybook's own freeText array
 * in app/(app)/contribute/actions.ts exactly, field for field — that
 * function is what decides whether a draft actually publishes, and this
 * count is the only preview of that decision a founder sees before opening
 * one. They were allowed to drift once already (actions.ts also checked
 * assets_raw, which has no equivalent here — the playbooks table has no
 * such column, so a marker only ever living in that textarea was invisible
 * to this count but still blocked the save), producing a draft that read
 * "0 fields need you" and then silently refused to publish. If either list
 * changes, change both.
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
