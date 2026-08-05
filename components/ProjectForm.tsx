'use client'

import { useActionState } from 'react'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { createProject } from '@/app/(app)/projects/actions'
import type { ActionState } from '@/app/(app)/contribute/actions'
import { CONTROL, Field } from '@/components/PlaybookForm'
import { defaultValueOf } from '@/lib/form-values'

export function ProjectForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(createProject, {})
  const router = useRouter()
  const dv = (name: string) => defaultValueOf(state.values, name)

  // createProject returns the new project's id in `ok` on success.
  useEffect(() => {
    if (state.ok && !state.error) router.push(`/projects/${state.ok}`)
  }, [state.ok, state.error, router])

  return (
    <form action={action} className="flex flex-col gap-5">
      <Field
        name="goal"
        label="What are you trying to achieve?"
        help="In your own words, with the number and the deadline if you have them. For example: get to 1000 developer users by the end of August."
        error={state.fieldErrors?.goal}
      >
        <textarea
          id="goal"
          name="goal"
          rows={3}
          required
          defaultValue={dv('goal')}
          className={CONTROL}
        />
      </Field>

      <Field name="target_date" label="Target date (optional)">
        <input
          id="target_date"
          name="target_date"
          type="date"
          defaultValue={dv('target_date')}
          className={CONTROL}
        />
      </Field>

      {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}

      <button
        type="submit"
        disabled={pending}
        className="rounded p-3 font-medium text-white disabled:opacity-50"
        style={{ background: 'var(--navy)' }}
      >
        {pending ? 'Working out where to start…' : 'Create the project'}
      </button>
    </form>
  )
}
