'use client'

import { useActionState } from 'react'
import { toggleSavedPlaybook } from '@/app/(app)/saved/actions'
import type { ActionState } from '@/app/(app)/contribute/actions'
import { BookmarkIcon } from './icons'

export function SaveButton({ playbookId, saved }: { playbookId: string; saved: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(toggleSavedPlaybook, {})

  return (
    <form action={action} className="inline-flex items-center gap-1.5">
      <input type="hidden" name="playbook_id" value={playbookId} />
      <input type="hidden" name="saved" value={String(saved)} />
      <button
        type="submit"
        disabled={pending}
        aria-pressed={saved}
        title={saved ? 'Remove from saved strategies' : 'Save this strategy'}
        className="rounded p-1 transition hover:bg-[var(--surface-muted)] disabled:opacity-50"
      >
        <BookmarkIcon filled={saved} className="h-4 w-4" />
        <span className="sr-only">{saved ? 'Remove from saved strategies' : 'Save this strategy'}</span>
      </button>
      {state.error && (
        <span className="font-[family-name:var(--font-space-mono)] text-xs" style={{ color: 'var(--gap)' }}>
          {state.error}
        </span>
      )}
    </form>
  )
}
