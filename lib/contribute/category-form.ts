import { z } from 'zod'
import { slugify } from '@/lib/import/normalize'

/** The eight bands the library groups categories under. */
export const STAGE_GROUP_OPTIONS = [
  'Foundation',
  'Discovery',
  'Presence',
  'Demand',
  'Pipeline',
  'Partnerships',
  'Operations',
  'Measurement',
] as const

export const categoryFormSchema = z.object({
  // Messages are user-facing — zod's defaults read as internal error text.
  title: z.string().min(1, 'Give the category a title.'),
  so_that: z.string().min(1, 'Finish the "so that…" sentence — it is what makes the job legible.'),
  stage_group: z.enum(STAGE_GROUP_OPTIONS, { error: 'Pick one of the eight bands.' }),
  rationale: z.string().nullable(),
})

export type CategoryFormInput = z.infer<typeof categoryFormSchema>

function text(form: FormData, key: string): string | null {
  const raw = form.get(key)
  if (typeof raw !== 'string') return null
  const t = raw.trim()
  return t.length ? t : null
}

export function parseCategoryForm(
  form: FormData,
): { ok: true; value: CategoryFormInput } | { ok: false; errors: Record<string, string> } {
  const parsed = categoryFormSchema.safeParse({
    title: text(form, 'title') ?? '',
    so_that: text(form, 'so_that') ?? '',
    stage_group: text(form, 'stage_group') ?? '',
    rationale: text(form, 'rationale'),
  })
  if (parsed.success) return { ok: true, value: parsed.data }

  const errors: Record<string, string> = {}
  for (const issue of parsed.error.issues) {
    const key = String(issue.path[0] ?? 'form')
    if (!errors[key]) errors[key] = issue.message
  }
  return { ok: false, errors }
}

/** Proposals sort after every seeded category (999 is the uncategorized bucket). */
const PROPOSAL_SORT_ORDER = 1000

export function prepareProposal(input: CategoryFormInput, userId: string) {
  return {
    slug: slugify(input.title),
    title: input.title,
    so_that: input.so_that,
    stage_group: input.stage_group,
    sort_order: PROPOSAL_SORT_ORDER,
    status: 'proposed' as const,
    proposed_by: userId,
    // NOT guide_md: that is the public guide rendered on the library card and
    // injected into every brief, so approving would publish the proposer's
    // private reasoning to every tenant.
    proposal_rationale: input.rationale,
  }
}
