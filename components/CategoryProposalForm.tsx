'use client'

import { useActionState } from 'react'
import { proposeCategory, type ActionState } from '@/app/(app)/contribute/actions'
import { Area, CONTROL, Field, SuccessBanner } from '@/components/PlaybookForm'
import { defaultValueOf } from '@/lib/form-values'
import { STAGE_GROUP_OPTIONS } from '@/lib/contribute/category-form'

export function CategoryProposalForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(proposeCategory, {})
  const fe = state.fieldErrors ?? {}
  // React resets the form on every submission, so the failure paths have to
  // echo the submission back as defaults or the proposal is retyped from
  // scratch — see `defaultValueOf`.
  const dv = (name: string) => defaultValueOf(state.values, name)

  if (state.ok) return <SuccessBanner message={state.ok} />

  return (
    <>
      <p className="mb-5 text-sm text-[var(--ink-muted)]">
        New categories are reviewed before they appear in the library. If an existing category is
        close, contributing a strategy to it is more useful than a near-duplicate.
      </p>

      <form action={action} className="flex flex-col gap-5">
        <Field name="title" label="Category title" error={fe.title}>
          <input
            id="title"
            name="title"
            required
            defaultValue={dv('title')}
            className={CONTROL}
          />
        </Field>

        <Field
          name="so_that"
          label="So that… (finish the sentence a founder would)"
          error={fe.so_that}
        >
          <input
            id="so_that"
            name="so_that"
            required
            defaultValue={dv('so_that')}
            className={CONTROL}
          />
        </Field>

        <Field name="stage_group" label="Which band does it belong to?" error={fe.stage_group}>
          <select
            id="stage_group"
            name="stage_group"
            required
            defaultValue={dv('stage_group')}
            className={CONTROL}
          >
            <option value="">Choose a band…</option>
            {STAGE_GROUP_OPTIONS.map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>
        </Field>

        <Field
          name="rationale"
          label="Why doesn't an existing category cover this?"
          error={fe.rationale}
        >
          <Area name="rationale" rows={3} defaultValue={dv('rationale')} />
        </Field>

        {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}

        <button
          type="submit"
          disabled={pending}
          className="rounded p-3 font-medium text-white disabled:opacity-50"
          style={{ background: 'var(--navy)' }}
        >
          {pending ? 'Sending…' : 'Propose this category'}
        </button>
      </form>
    </>
  )
}
