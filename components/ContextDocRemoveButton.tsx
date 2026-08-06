'use client'

import { useActionState } from 'react'
import { deleteContextDoc, type ContextActionState } from '@/app/(app)/contribute/(tabs)/context/actions'

/**
 * Two-step remove control for one filed context document.
 *
 * Follows DiscardButton (components/DraftList.tsx) — the only other
 * destructive per-row control in this codebase — wired through
 * `useActionState` so the pending state and the action's own error text are
 * both visible, and the disabled submit button is the same double-submit
 * guard DiscardButton relies on. `<details>`/`<summary>` adds the one thing
 * DiscardButton doesn't need: a confirm step. Discarding a draft you just
 * created yourself is low-stakes; deleting the only copy of a document every
 * brief, chat turn and suggestions refresh already reads is not, so this
 * requires a second, explicit click before it submits anything.
 */
export function ContextDocRemoveButton({
  docId,
  label,
}: {
  docId: string
  label: string
}) {
  const [state, action, pending] = useActionState<ContextActionState, FormData>(
    deleteContextDoc,
    {},
  )

  return (
    <details className="shrink-0 text-right">
      <summary
        aria-label={`Remove ${label}`}
        className="cursor-pointer list-none font-[family-name:var(--font-space-mono)] text-xs underline [&::-webkit-details-marker]:hidden"
      >
        Remove
      </summary>
      <form action={action} className="mt-2 flex flex-col items-end gap-1">
        <input type="hidden" name="doc_id" value={docId} />
        <span className="max-w-[16rem] text-xs text-[var(--ink-muted)]">
          This can&apos;t be undone — the extracted text is the only copy kept here.
        </span>
        <button
          type="submit"
          disabled={pending}
          className="font-[family-name:var(--font-space-mono)] text-xs underline disabled:opacity-50"
          style={{ color: 'var(--persimmon)' }}
        >
          {pending ? 'Removing…' : 'Confirm remove'}
        </button>
        {state.error && (
          <span role="alert" className="text-xs text-red-600">
            {state.error}
          </span>
        )}
      </form>
    </details>
  )
}
