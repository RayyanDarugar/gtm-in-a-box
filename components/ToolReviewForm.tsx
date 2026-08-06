'use client'

import { useActionState, useMemo, useState } from 'react'
import { submitToolReview, type ActionState } from '@/app/(app)/contribute/actions'
import { NEW_TOOL_VALUE } from '@/lib/contribute/tool-form'
import { RATING_OPTIONS, TOOL_CATEGORY_OPTIONS, formatRatingLabel } from '@/lib/tools/categories'
import { Area, CONTROL, Field, SuccessBanner } from '@/components/PlaybookForm'
import { defaultValueOf, type FormValues } from '@/lib/form-values'
import type { MyToolReview, ToolOption } from '@/lib/retrieval/tools'

export function ToolReviewForm({
  tools,
  myReviews,
}: {
  tools: ToolOption[]
  myReviews: Record<string, MyToolReview | undefined>
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(submitToolReview, {})
  const fe = state.fieldErrors ?? {}

  const [toolId, setToolId] = useState(() => defaultValueOf(state.values, 'tool_id'))
  const isNewTool = toolId === NEW_TOOL_VALUE
  const existingReview = myReviews[toolId]

  // submitToolReview upserts on (tool_id, created_by), replacing every
  // column — so a founder editing their March review of Notion must see
  // what they wrote then, or changing only the rating silently nulls out
  // good_for/bad_for/tips_and_tricks. `prefill` is that existing review,
  // shaped like the `FormValues` a failed submission echoes back.
  //
  // `existingReview.id` is also emitted below as a hidden `review_id`
  // field, and only when this pre-fill actually happens — that hidden field
  // is what lets the server tell a genuine edit (this form, pre-filled from
  // this exact review) apart from a blank form that merely landed on a
  // tool_id that happens to already have a review (typed name resolving
  // onto an existing tool; a stale page whose pre-fill query failed). See
  // the check above the upsert in app/(app)/contribute/actions.ts.
  const prefill: FormValues | undefined = existingReview
    ? {
        rating: String(existingReview.rating),
        use_case: existingReview.use_case ?? '',
        good_for: existingReview.good_for ?? '',
        bad_for: existingReview.bad_for ?? '',
        tips_and_tricks: existingReview.tips_and_tricks ?? '',
      }
    : undefined

  // Same precedence CompanySettingsForm and PlaybookForm use: an echoed
  // failed submission wins over the pre-filled row. But only for the tool it
  // was submitted for — switch to a different tool after a failure and the
  // stale echo must not follow onto it, so `prefill` (or blank, for one
  // never reviewed) takes over instead. `key={toolId}` on the fields below
  // forces them to remount on that switch: they're uncontrolled
  // (`defaultValue`), which only takes effect at mount, so changing which
  // value `dv` returns on a plain re-render would not otherwise be visible.
  const echoedTool = state.values ? defaultValueOf(state.values, 'tool_id') : undefined
  const dv = (name: string) => defaultValueOf(echoedTool === toolId ? state.values : prefill, name)

  const byCategory = useMemo(() => {
    const map = new Map<string, ToolOption[]>()
    for (const t of tools) map.set(t.category, [...(map.get(t.category) ?? []), t])
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [tools])

  if (state.ok) return <SuccessBanner message={state.ok} />

  const selectedTool = tools.find((t) => t.id === toolId)

  return (
    <form action={action} className="flex flex-col gap-5">
      {existingReview && <input type="hidden" name="review_id" value={existingReview.id} />}

      <Field name="tool_id" label="Which tool?" error={fe.tool_id}>
        <select
          id="tool_id"
          name="tool_id"
          required
          value={toolId}
          onChange={(e) => setToolId(e.target.value)}
          className={CONTROL}
        >
          <option value="">Choose a tool…</option>
          <option value={NEW_TOOL_VALUE}>+ Add a tool that isn&apos;t listed</option>
          {byCategory.map(([category, options]) => (
            <optgroup key={category} label={category}>
              {options.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </Field>

      {!isNewTool && existingReview && selectedTool && (
        <p
          role="status"
          className="rounded border p-3 text-sm"
          style={{ borderColor: 'var(--border)', background: 'var(--surface-muted)' }}
        >
          You already reviewed <strong>{selectedTool.name}</strong>. Submitting here replaces
          that review — it does not add a second one.
        </p>
      )}

      {isNewTool && (
        <div
          className="flex flex-col gap-5 rounded border p-4"
          style={{ borderColor: 'var(--border)', background: 'var(--surface-muted)' }}
        >
          <Field name="new_tool_name" label="Tool name" error={fe.new_tool_name}>
            <input
              id="new_tool_name"
              name="new_tool_name"
              required
              defaultValue={dv('new_tool_name')}
              className={CONTROL}
            />
          </Field>

          <Field name="new_tool_link" label="Link" error={fe.new_tool_link}>
            <input
              id="new_tool_link"
              name="new_tool_link"
              required
              placeholder="example.com"
              defaultValue={dv('new_tool_link')}
              className={CONTROL}
            />
          </Field>

          <Field name="new_tool_category" label="Category" error={fe.new_tool_category}>
            <select
              id="new_tool_category"
              name="new_tool_category"
              required
              defaultValue={dv('new_tool_category')}
              className={CONTROL}
            >
              <option value="">Choose a category…</option>
              {TOOL_CATEGORY_OPTIONS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </Field>
        </div>
      )}

      <Field key={`rating-${toolId}`} name="rating" label="Rating" error={fe.rating}>
        <select id="rating" name="rating" required defaultValue={dv('rating')} className={CONTROL}>
          <option value="">Choose a rating…</option>
          {RATING_OPTIONS.map((r) => (
            <option key={r} value={r}>{formatRatingLabel(r)}</option>
          ))}
        </select>
      </Field>

      <Field key={`use_case-${toolId}`} name="use_case" label="What did you use it for?" error={fe.use_case}>
        <Area name="use_case" rows={3} defaultValue={dv('use_case')} />
      </Field>

      <Field key={`good_for-${toolId}`} name="good_for" label="Good for" error={fe.good_for}>
        <Area name="good_for" rows={3} defaultValue={dv('good_for')} />
      </Field>

      <Field key={`bad_for-${toolId}`} name="bad_for" label="Bad for" error={fe.bad_for}>
        <Area name="bad_for" rows={3} defaultValue={dv('bad_for')} />
      </Field>

      <Field
        key={`tips_and_tricks-${toolId}`}
        name="tips_and_tricks"
        label="Tips and tricks"
        error={fe.tips_and_tricks}
      >
        <Area name="tips_and_tricks" rows={3} defaultValue={dv('tips_and_tricks')} />
      </Field>

      <p className="text-sm text-[var(--ink-muted)]">
        Your name and email go on this review so other hive members can reach out to you about it.
      </p>

      {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}

      <button
        type="submit"
        disabled={pending}
        className="rounded p-3 font-medium text-white disabled:opacity-50"
        style={{ background: 'var(--navy)' }}
      >
        {pending ? 'Saving…' : 'Submit your review'}
      </button>
    </form>
  )
}
