'use client'

import { useActionState } from 'react'
import { COMPANY_TYPES, MOTIONS, STAGES, type Org } from '@/lib/types'
import { checkedValues, defaultValueOf } from '@/lib/form-values'
import { updateCompany } from '@/app/(app)/team/actions'

/**
 * Edits the one `orgs` row every member of this workspace shares. Defaults
 * come from `org` on first render; a failed save re-renders with the echoed
 * submission instead (`state.values`), same pattern as `OnboardingPage`.
 */
export function CompanySettingsForm({ org }: { org: Org }) {
  const [state, formAction, pending] = useActionState(updateCompany, null)

  const dv = (name: string, fallback = '') =>
    state?.values ? defaultValueOf(state.values, name) : fallback

  const checkedMotions = state?.values
    ? checkedValues(state.values, 'target_motions')
    : new Set(org.target_motions ?? [])

  return (
    <form action={formAction} className="mt-8 flex flex-col gap-5">
      <label className="flex flex-col gap-2">
        <span className="font-semibold">Company name</span>
        <input
          name="name"
          required
          defaultValue={dv('name', org.name)}
          className="rounded border border-[var(--border)] p-3"
        />
      </label>

      <label className="flex flex-col gap-2">
        <span className="font-semibold">What does your product do?</span>
        <textarea name="description" rows={3} defaultValue={dv('description', org.description ?? '')}
          className="rounded border border-[var(--border)] p-3" />
      </label>

      <label className="flex flex-col gap-2">
        <span className="font-semibold">What problem does it solve?</span>
        <textarea name="problem_solved" rows={3} defaultValue={dv('problem_solved', org.problem_solved ?? '')}
          className="rounded border border-[var(--border)] p-3" />
      </label>

      <label className="flex flex-col gap-2">
        <span className="font-semibold">Who do you sell to?</span>
        <textarea name="icp" rows={2} defaultValue={dv('icp', org.icp ?? '')}
          className="rounded border border-[var(--border)] p-3" />
      </label>

      <label className="flex flex-col gap-2">
        <span className="font-semibold">Stage</span>
        <select name="stage" defaultValue={dv('stage', org.stage ?? '')}
          className="rounded border border-[var(--border)] p-3">
          <option value="">Not sure yet</option>
          {STAGES.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-2">
        <span className="font-semibold">Company type</span>
        <select name="company_type" defaultValue={dv('company_type', org.company_type ?? '')}
          className="rounded border border-[var(--border)] p-3">
          <option value="">Not sure yet</option>
          {COMPANY_TYPES.map((c) => (
            <option key={c.value} value={c.value}>{c.label}</option>
          ))}
        </select>
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="font-semibold">GTM motions you have in mind</legend>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {MOTIONS.filter((m) => !['all', 'other'].includes(m.slug)).map((m) => (
            <label key={m.slug} className="flex items-center gap-2">
              <input type="checkbox" name="target_motions" value={m.slug}
                defaultChecked={checkedMotions.has(m.slug)} />
              <span>{m.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {state?.error && (
        <p role="alert" className="text-sm text-red-600">{state.error}</p>
      )}
      {state?.ok && (
        <p className="text-sm" style={{ color: 'var(--mint)' }}>{state.ok}</p>
      )}

      <button type="submit" disabled={pending}
        className="self-start rounded bg-[var(--navy)] px-6 py-3 font-medium text-white disabled:opacity-50">
        {pending ? 'Saving…' : 'Save changes'}
      </button>
    </form>
  )
}
