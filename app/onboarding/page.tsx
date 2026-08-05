'use client'

import { useActionState } from 'react'
import { COMPANY_TYPES, MOTIONS, STAGES } from '@/lib/types'
import { checkedValues, defaultValueOf } from '@/lib/form-values'
import { saveOnboarding } from './actions'

export default function OnboardingPage() {
  const [state, formAction, pending] = useActionState(saveOnboarding, null)
  // React resets the form on every submission, so a failure has to restore
  // these or three paragraphs about the company are retyped from scratch.
  const dv = (name: string) => defaultValueOf(state?.values, name)
  const checkedMotions = checkedValues(state?.values, 'target_motions')

  return (
    <main className="mx-auto max-w-2xl p-8">
      <h1 className="text-5xl font-semibold">Tell us about your company</h1>
      <p className="mt-3 text-[var(--ink-muted)]">
        Everything here is optional. The more you share, the more specific the guidance —
        but you can start with nothing and fill it in later.
      </p>

      <form action={formAction} className="mt-8 flex flex-col gap-5">
        <label className="flex flex-col gap-2">
          <span className="font-semibold">What does your product do?</span>
          <textarea name="description" rows={3} defaultValue={dv('description')}
            className="rounded border border-[var(--border)] p-3" />
        </label>

        <label className="flex flex-col gap-2">
          <span className="font-semibold">What problem does it solve?</span>
          <textarea name="problem_solved" rows={3} defaultValue={dv('problem_solved')}
            className="rounded border border-[var(--border)] p-3" />
        </label>

        <label className="flex flex-col gap-2">
          <span className="font-semibold">Who do you sell to?</span>
          <textarea name="icp" rows={2} defaultValue={dv('icp')}
            className="rounded border border-[var(--border)] p-3" />
        </label>

        <label className="flex flex-col gap-2">
          <span className="font-semibold">Stage</span>
          <select name="stage" defaultValue={dv('stage')}
            className="rounded border border-[var(--border)] p-3">
            <option value="">Not sure yet</option>
            {STAGES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-2">
          <span className="font-semibold">Company type</span>
          <select name="company_type" defaultValue={dv('company_type')}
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

        <button type="submit" disabled={pending}
          className="rounded bg-[var(--navy)] p-3 font-medium text-white disabled:opacity-50">
          {pending ? 'Saving…' : 'Go to my library'}
        </button>
      </form>
    </main>
  )
}
