'use client'

import { useActionState } from 'react'
import { submitPlaybook, updateDraftPlaybook, type ActionState } from '@/app/(app)/contribute/actions'
import { CONFIDENCE_ORDER, CONFIDENCE_TOKENS } from '@/lib/brand'
import { MOTIONS } from '@/lib/types'
import { checkedValues, defaultValueOf, type FormValues } from '@/lib/form-values'

export const CONTROL = 'rounded border border-[var(--border)] bg-[var(--surface)] p-2'

export function Field({
  name, label, help, error, children,
}: {
  name: string; label: string; help?: string; error?: string; children: React.ReactNode
}) {
  return (
    <label htmlFor={name} className="flex flex-col gap-1">
      <span className="font-semibold">{label}</span>
      {help && <span className="text-sm text-[var(--ink-muted)]">{help}</span>}
      {children}
      {error && <span role="alert" className="text-sm text-red-600">{error}</span>}
    </label>
  )
}

export function Area({
  name, rows = 2, required, defaultValue,
}: {
  name: string; rows?: number; required?: boolean; defaultValue?: string
}) {
  return (
    <textarea
      id={name}
      name={name}
      rows={rows}
      required={required}
      defaultValue={defaultValue ?? ''}
      className={CONTROL}
    />
  )
}

export function SuccessBanner({ message }: { message: string }) {
  return (
    <p role="status" className="rounded-lg border-2 p-6" style={{ borderColor: 'var(--mint)' }}>
      {message}
    </p>
  )
}

export function PlaybookForm({
  categories,
  initial,
  draftId,
}: {
  categories: { id: string; title: string }[]
  initial?: FormValues
  draftId?: string
}) {
  // Editing a draft posts to updateDraftPlaybook instead of submitPlaybook —
  // chosen once, from the draftId prop, which does not change across this
  // component's lifetime (a page navigation remounts it rather than toggling
  // it in place).
  const [state, action, pending] = useActionState<ActionState, FormData>(
    draftId ? updateDraftPlaybook : submitPlaybook,
    {},
  )
  const fe = state.fieldErrors ?? {}
  // Same precedence CompanySettingsForm uses: an echoed failed submission
  // wins over the prefilled row, so a mistyped field on save doesn't discard
  // everything else the founder already fixed.
  const dv = (name: string) => defaultValueOf(state.values ?? initial, name)
  const checkedMotions = checkedValues(state.values ?? initial, 'motions')

  if (state.ok) return <SuccessBanner message={state.ok} />

  return (
    <form action={action} className="flex flex-col gap-5">
      {draftId && <input type="hidden" name="draft_id" value={draftId} />}
      <Field name="jtbd_id" label="Which job does this belong to?" error={fe.jtbd_id}>
        <select
          id="jtbd_id"
          name="jtbd_id"
          required
          defaultValue={dv('jtbd_id')}
          className={CONTROL}
        >
          <option value="">Choose a category…</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.title}</option>
          ))}
        </select>
      </Field>

      <Field
        name="one_sentence"
        label="In one sentence, what does this help someone accomplish?"
        error={fe.one_sentence}
      >
        <input
          id="one_sentence"
          name="one_sentence"
          required
          defaultValue={dv('one_sentence')}
          className={CONTROL}
        />
      </Field>

      <Field
        name="what_we_tried"
        label="What you did — the story"
        help="Workflow, tools used, what actually happened. Long is good."
        error={fe.what_we_tried}
      >
        <Area name="what_we_tried" rows={6} required defaultValue={dv('what_we_tried')} />
      </Field>

      <Field name="use_when" label="Use this when" error={fe.use_when}>
        <Area name="use_when" rows={3} defaultValue={dv('use_when')} />
      </Field>

      <Field
        name="do_not_use_when"
        label="Do NOT use this when"
        help="This is the field that stops someone burning a week on the wrong approach."
        error={fe.do_not_use_when}
      >
        <Area name="do_not_use_when" rows={3} defaultValue={dv('do_not_use_when')} />
      </Field>

      <Field name="desired_outcome" label="Desired outcome" error={fe.desired_outcome}>
        <Area name="desired_outcome" defaultValue={dv('desired_outcome')} />
      </Field>

      <Field name="progress_signals" label="Progress signals" error={fe.progress_signals}>
        <Area name="progress_signals" defaultValue={dv('progress_signals')} />
      </Field>

      <Field name="inputs_required" label="Inputs required" error={fe.inputs_required}>
        <Area name="inputs_required" defaultValue={dv('inputs_required')} />
      </Field>

      <Field name="outputs_produced" label="Outputs produced" error={fe.outputs_produced}>
        <Area name="outputs_produced" defaultValue={dv('outputs_produced')} />
      </Field>

      <Field name="what_worked" label="What worked" error={fe.what_worked}>
        <Area name="what_worked" defaultValue={dv('what_worked')} />
      </Field>

      <Field name="what_did_not_work" label="What did not work" error={fe.what_did_not_work}>
        <Area name="what_did_not_work" defaultValue={dv('what_did_not_work')} />
      </Field>

      <Field name="evidence" label="Evidence" error={fe.evidence}>
        <Area name="evidence" defaultValue={dv('evidence')} />
      </Field>

      <Field name="confidence" label="How confident are you in this?" error={fe.confidence}>
        <select
          id="confidence"
          name="confidence"
          defaultValue={dv('confidence')}
          className={CONTROL}
        >
          <option value="">Not sure yet</option>
          {CONFIDENCE_ORDER.map((level) => (
            <option key={level} value={level}>{CONFIDENCE_TOKENS[level].label}</option>
          ))}
        </select>
      </Field>

      <fieldset className="flex flex-col gap-1">
        <legend className="font-semibold">GTM motions this fits</legend>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {MOTIONS.filter((m) => !['all', 'other'].includes(m.slug)).map((m) => (
            <label key={m.slug} className="flex items-center gap-2">
              <input
                type="checkbox"
                name="motions"
                value={m.slug}
                defaultChecked={checkedMotions.has(m.slug)}
              />
              <span>{m.label}</span>
            </label>
          ))}
        </div>
        {fe.motions && <span role="alert" className="text-sm text-red-600">{fe.motions}</span>}
      </fieldset>

      <Field
        name="assets"
        label="Assets"
        help="Links to templates, prompts, tools, examples, or code. Paste them however you like."
        error={fe.assets_raw}
      >
        <Area name="assets" defaultValue={dv('assets')} />
      </Field>

      <Field name="customization" label="How to customize it" error={fe.customization}>
        <Area name="customization" defaultValue={dv('customization')} />
      </Field>

      <Field name="open_questions" label="Open questions" error={fe.open_questions}>
        <Area name="open_questions" defaultValue={dv('open_questions')} />
      </Field>

      {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}

      <button
        type="submit"
        disabled={pending}
        className="rounded p-3 font-medium text-white disabled:opacity-50"
        style={{ background: 'var(--navy)' }}
      >
        {pending ? 'Saving…' : draftId ? 'Save changes' : 'Contribute this playbook'}
      </button>
    </form>
  )
}
