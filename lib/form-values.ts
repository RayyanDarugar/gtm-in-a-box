/**
 * Echoing a failed submission back to its form.
 *
 * React 19 calls `requestFormReset` on every `<form action={fn}>` submission,
 * before the action runs, and honours it whatever the action returns. An input
 * with no `defaultValue` therefore comes back empty once a failed action
 * re-renders — someone who writes a long answer and mistypes one field loses
 * all of it.
 *
 * The fix is for every failure path to return the raw submission, and for the
 * form to use it as its defaults: the reset restores *to* those defaults.
 *
 * Two rules, both load-bearing:
 *   - Include the values on EVERY failure return and on NO success return, or
 *     a fresh form is pre-filled with the previous submission.
 *   - Never echo a secret. `omit` exists for exactly that.
 */

export type FormValues = Record<string, string | string[]>

/** Field names never echoed back, whatever the caller asks for. */
const ALWAYS_OMIT = ['password']

export function submittedValues(formData: FormData, omit: string[] = []): FormValues {
  const skip = new Set([...ALWAYS_OMIT, ...omit])
  const values: FormValues = {}

  for (const [key, raw] of formData.entries()) {
    // `$`-prefixed keys are React's internal action-id fields; a non-string
    // entry is an uploaded File, which has no meaningful default.
    if (key.startsWith('$') || skip.has(key) || typeof raw !== 'string') continue

    const existing = values[key]
    if (existing === undefined) values[key] = raw
    else if (Array.isArray(existing)) existing.push(raw)
    else values[key] = [existing, raw]
  }

  return values
}

/** One echoed value as a `defaultValue` string. Multi-value fields (checkbox
 *  groups) are read with `checkedValues` instead. */
export function defaultValueOf(values: FormValues | undefined, name: string): string {
  const v = values?.[name]
  return typeof v === 'string' ? v : ''
}

/** The set of checked values for a checkbox group. One box arrives as a
 *  string, several as an array, none as undefined. */
export function checkedValues(values: FormValues | undefined, name: string): Set<string> {
  return new Set([values?.[name] ?? []].flat())
}
