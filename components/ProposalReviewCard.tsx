'use client'

import { useActionState } from 'react'
import {
  approveProposal,
  mergeProposal,
  rejectProposal,
} from '@/app/(app)/admin/proposals/actions'
import type { ActionState } from '@/app/(app)/contribute/actions'
import { Field } from '@/components/PlaybookForm'

export interface ProposalView {
  id: string
  title: string
  so_that: string
  stage_group: string
  /** The proposer's "why doesn't an existing category cover this?" answer. */
  rationale: string | null
  proposer: string | null
}

const CONTROL = 'rounded border border-[var(--border)] bg-[var(--surface)] p-2'

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="font-[family-name:var(--font-space-mono)] text-xs uppercase tracking-wide text-[var(--ink-muted)]">
        {label}
      </dt>
      <dd className="mt-1 whitespace-pre-line">{value}</dd>
    </div>
  )
}

export function ProposalReviewCard({
  proposal,
  categories,
}: {
  proposal: ProposalView
  categories: { id: string; title: string }[]
}) {
  const [approveState, approve, approving] = useActionState<ActionState, FormData>(
    approveProposal,
    {},
  )
  const [rejectState, reject, rejecting] = useActionState<ActionState, FormData>(
    rejectProposal,
    {},
  )
  const [mergeState, merge, merging] = useActionState<ActionState, FormData>(
    mergeProposal,
    {},
  )

  const busy = approving || rejecting || merging
  // A successful approve/reject/merge removes the card on revalidation, so
  // only failures ever have a card left to render into.
  const error = approveState.error ?? rejectState.error ?? mergeState.error ?? null
  const targetField = `target_jtbd_id-${proposal.id}`

  return (
    <article
      className="rounded-lg border p-6"
      style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
    >
      <h2 className="text-2xl font-semibold">{proposal.title}</h2>
      <p className="mt-1 text-[var(--ink-muted)]">So that {proposal.so_that}</p>

      <dl className="mt-5 flex flex-col gap-4">
        <Detail label="Stage band" value={proposal.stage_group} />
        {proposal.rationale && <Detail label="Why it is needed" value={proposal.rationale} />}
        <Detail label="Proposed by" value={proposal.proposer ?? 'Unknown'} />
      </dl>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <form action={approve}>
          <input type="hidden" name="id" value={proposal.id} />
          <button
            type="submit"
            disabled={busy}
            className="rounded p-3 font-medium text-white disabled:opacity-50"
            style={{ background: 'var(--navy)' }}
          >
            {approving ? 'Approving…' : 'Approve'}
          </button>
        </form>

        <form action={reject}>
          <input type="hidden" name="id" value={proposal.id} />
          <button
            type="submit"
            disabled={busy}
            className="rounded border p-3 font-medium disabled:opacity-50"
            style={{ borderColor: 'var(--border)' }}
          >
            {rejecting ? 'Rejecting…' : 'Reject'}
          </button>
        </form>
      </div>

      <form
        action={merge}
        className="mt-6 border-t pt-6"
        style={{ borderColor: 'var(--border)' }}
      >
        <input type="hidden" name="id" value={proposal.id} />
        <Field
          name={targetField}
          label="Or merge it into an existing category"
          help="Moves any strategies filed under this proposal across, then removes the proposal."
        >
          <select
            id={targetField}
            name="target_jtbd_id"
            required
            defaultValue=""
            className={CONTROL}
          >
            <option value="">Choose a category…</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.title}</option>
            ))}
          </select>
        </Field>
        <button
          type="submit"
          disabled={busy}
          className="mt-3 rounded border p-3 font-medium disabled:opacity-50"
          style={{ borderColor: 'var(--mint)' }}
        >
          {merging ? 'Merging…' : 'Merge'}
        </button>
      </form>

      {error && <p role="alert" className="mt-4 text-sm text-red-600">{error}</p>}
    </article>
  )
}
