import { z } from 'zod'
import { normalizeName } from '@/lib/import/normalize'
import { TOOL_CATEGORY_OPTIONS } from '@/lib/tools/categories'

/** Sentinel `tool_id` value meaning "this isn't in the list yet" — the form
 *  then requires the new-tool fields instead of an existing tool's id. */
export const NEW_TOOL_VALUE = '__new__'

const RATING_STEP_ERROR = 'Pick a rating from half a star to five stars.'

function text(form: FormData, key: string): string | null {
  const raw = form.get(key)
  if (typeof raw !== 'string') return null
  const t = raw.trim()
  return t.length ? t : null
}

const toolReviewFormSchema = z
  .object({
    tool_id: z.string().min(1, 'Choose a tool, or add a new one.'),
    new_tool_name: z.string().nullable(),
    new_tool_link: z.string().nullable(),
    new_tool_category: z.string().nullable(),
    rating: z
      .number({ error: 'Rate it from half a star to five stars.' })
      .min(0.5, RATING_STEP_ERROR)
      .max(5, RATING_STEP_ERROR)
      .refine((r) => Number.isInteger(r * 2), RATING_STEP_ERROR),
    use_case: z.string().nullable(),
    good_for: z.string().nullable(),
    bad_for: z.string().nullable(),
    tips_and_tricks: z.string().nullable(),
  })
  .superRefine((val, ctx) => {
    // Only a brand-new tool needs its own name/link/category — an existing
    // one already has them, and re-requiring them here would block a review
    // on fields the form doesn't even show for that path.
    if (val.tool_id !== NEW_TOOL_VALUE) return
    if (!val.new_tool_name) {
      ctx.addIssue({ code: 'custom', path: ['new_tool_name'], message: 'Name the tool.' })
    }
    if (!val.new_tool_link) {
      ctx.addIssue({ code: 'custom', path: ['new_tool_link'], message: 'Link to the tool.' })
    }
    if (
      !val.new_tool_category
      || !(TOOL_CATEGORY_OPTIONS as readonly string[]).includes(val.new_tool_category)
    ) {
      ctx.addIssue({ code: 'custom', path: ['new_tool_category'], message: 'Pick one of the categories.' })
    }
  })

export type ToolReviewFormInput = z.infer<typeof toolReviewFormSchema>

export function parseToolReviewForm(
  form: FormData,
): { ok: true; value: ToolReviewFormInput } | { ok: false; errors: Record<string, string> } {
  const rawRating = text(form, 'rating')
  const candidate = {
    tool_id: text(form, 'tool_id') ?? '',
    new_tool_name: text(form, 'new_tool_name'),
    new_tool_link: text(form, 'new_tool_link'),
    new_tool_category: text(form, 'new_tool_category'),
    rating: rawRating === null ? Number.NaN : Number(rawRating),
    use_case: text(form, 'use_case'),
    good_for: text(form, 'good_for'),
    bad_for: text(form, 'bad_for'),
    tips_and_tricks: text(form, 'tips_and_tricks'),
  }

  const parsed = toolReviewFormSchema.safeParse(candidate)
  if (parsed.success) return { ok: true, value: parsed.data }

  const errors: Record<string, string> = {}
  for (const issue of parsed.error.issues) {
    const key = String(issue.path[0] ?? 'form')
    if (!errors[key]) errors[key] = issue.message
  }
  return { ok: false, errors }
}

function normalizeLink(raw: string): string {
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
}

export interface PreparedNewTool {
  name: string
  normalized_name: string
  link: string
  category: string
  created_by: string
}

/** Only called when `input.tool_id === NEW_TOOL_VALUE` — the superRefine
 *  above guarantees the three new-tool fields are non-null by then. */
export function prepareNewTool(input: ToolReviewFormInput, userId: string): PreparedNewTool {
  return {
    name: input.new_tool_name!.trim(),
    normalized_name: normalizeName(input.new_tool_name),
    link: normalizeLink(input.new_tool_link!),
    category: input.new_tool_category!,
    created_by: userId,
  }
}

export interface PreparedToolReview {
  tool_id: string
  contributor_id: string | null
  created_by: string
  rating: number
  use_case: string | null
  good_for: string | null
  bad_for: string | null
  tips_and_tricks: string | null
}

export function prepareToolReview(
  input: ToolReviewFormInput,
  toolId: string,
  contributorId: string | null,
  userId: string,
): PreparedToolReview {
  return {
    tool_id: toolId,
    contributor_id: contributorId,
    created_by: userId,
    rating: input.rating,
    use_case: input.use_case,
    good_for: input.good_for,
    bad_for: input.bad_for,
    tips_and_tricks: input.tips_and_tricks,
  }
}

/**
 * Whether a submission is allowed to reach the `tool_reviews` upsert.
 *
 * The upsert replaces every column, so it is only safe when the submitter
 * demonstrably saw the review it is about to overwrite. `ToolReviewForm`
 * proves that by echoing the existing review's id back in a hidden field —
 * emitted only when the form actually pre-filled from that review — so a
 * blank form (never pre-filled, or pre-filled from a stale/failed query)
 * carries no id, or the wrong one, and is refused here rather than trusted.
 *
 * `existingReviewId` is `null` when the caller has no review for the
 * resolved tool yet — nothing to overwrite, so any submission (including no
 * hidden field at all) is a fresh review and always proceeds.
 */
export function mayUpsertToolReview(
  existingReviewId: string | null,
  submittedReviewId: string,
): boolean {
  return existingReviewId === null || existingReviewId === submittedReviewId
}
