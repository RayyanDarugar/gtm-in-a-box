import type { SupabaseClient } from '@supabase/supabase-js'
import { isMissingRelationError } from '@/lib/retrieval/projects'
import { TOOL_CATEGORY_OPTIONS } from '@/lib/tools/categories'
import type { Contributor, ToolReview, ToolWithReviews } from '@/lib/types'

export const TOOL_SELECT = `
  id, name, normalized_name, link, category, created_at,
  tool_reviews (
    id, tool_id, created_by, rating, use_case, good_for, bad_for, tips_and_tricks, created_at,
    contributors ( id, name, email, bio )
  )
`

export type ToolCategoryCount = { category: string; count: number }

/** Every canonical category, in order, even at zero — the taxonomy is fixed
 *  (unlike jtbd's open-ended `stage_group`), so the sidebar and the
 *  directory page always show all nine rather than only the ones with a
 *  tool in them yet. A category outside the canonical nine (should never
 *  happen — the form validates against the same list) sorts to the end
 *  rather than getting silently dropped. */
export function groupToolCategoryCounts(tools: { category: string }[]): ToolCategoryCount[] {
  const counts = new Map<string, number>()
  for (const cat of TOOL_CATEGORY_OPTIONS) counts.set(cat, 0)
  for (const t of tools) counts.set(t.category, (counts.get(t.category) ?? 0) + 1)

  const canonical = TOOL_CATEGORY_OPTIONS as readonly string[]
  const rank = (c: string) => {
    const i = canonical.indexOf(c)
    return i === -1 ? canonical.length : i
  }

  return [...counts.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => rank(a.category) - rank(b.category) || a.category.localeCompare(b.category))
}

/** Stays tolerant of a missing `tools` relation (PGRST205/42P01) rather than
 *  throwing: this call sits inside getShellNav's Promise.all (see
 *  lib/retrieval/shell.ts), so an unhandled error here would degrade the
 *  *entire* sidebar — bands, chats, projects, everything — not just the
 *  tools rows, and the tools migration can land after this code does. See
 *  isMissingRelationError in lib/retrieval/projects.ts for the two codes
 *  this tolerates and why. Any other error still throws. */
export async function getToolCategoryCounts(db: SupabaseClient): Promise<ToolCategoryCount[]> {
  const { data, error } = await db.from('tools').select('category')
  if (error) {
    if (isMissingRelationError(error.code)) return groupToolCategoryCounts([])
    throw new Error(`getToolCategoryCounts: ${error.message}`)
  }
  return groupToolCategoryCounts((data ?? []) as { category: string }[])
}

function mean(values: number[]): number | null {
  if (!values.length) return null
  return values.reduce((a, b) => a + b, 0) / values.length
}

/** One `tools` row (with its embedded `tool_reviews`) as returned by
 *  `TOOL_SELECT`, mapped into the display shape. Newest review first. */
export function mapToolRow(row: unknown): ToolWithReviews {
  const r = row as Record<string, unknown> & {
    tool_reviews: (Record<string, unknown> & { contributors: Contributor | null })[] | null
  }

  const reviews: ToolReview[] = (r.tool_reviews ?? [])
    .map((rev) => ({
      id: rev.id as string,
      tool_id: rev.tool_id as string,
      created_by: (rev.created_by as string | null) ?? null,
      contributor: rev.contributors ?? null,
      rating: Number(rev.rating),
      use_case: rev.use_case as string | null,
      good_for: rev.good_for as string | null,
      bad_for: rev.bad_for as string | null,
      tips_and_tricks: rev.tips_and_tricks as string | null,
      created_at: rev.created_at as string,
    }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))

  return {
    id: r.id as string,
    name: r.name as string,
    normalized_name: r.normalized_name as string,
    link: r.link as string | null,
    category: r.category as string,
    created_at: r.created_at as string,
    reviews,
    avgRating: mean(reviews.map((rev) => rev.rating)),
    reviewCount: reviews.length,
  }
}

export type ToolCategoryGroup = { category: string; tools: ToolWithReviews[] }

/** Groups tools under every canonical category (empty ones included, for
 *  the same reason as `groupToolCategoryCounts`), sorting each category's
 *  tools by average rating — best-reviewed first, un-reviewed last — then
 *  name. */
export function buildToolDirectory(tools: ToolWithReviews[]): ToolCategoryGroup[] {
  const byCategory = new Map<string, ToolWithReviews[]>()
  for (const cat of TOOL_CATEGORY_OPTIONS) byCategory.set(cat, [])
  for (const t of tools) {
    byCategory.set(t.category, [...(byCategory.get(t.category) ?? []), t])
  }

  const canonical = TOOL_CATEGORY_OPTIONS as readonly string[]
  const rank = (c: string) => {
    const i = canonical.indexOf(c)
    return i === -1 ? canonical.length : i
  }

  return [...byCategory.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
    .map(([category, list]) => ({
      category,
      tools: [...list].sort((a, b) => {
        if (a.avgRating === null && b.avgRating === null) return a.name.localeCompare(b.name)
        if (a.avgRating === null) return 1
        if (b.avgRating === null) return -1
        return b.avgRating - a.avgRating || a.name.localeCompare(b.name)
      }),
    }))
}

/** The full tool directory, grouped by category. RLS on `tools` and
 *  `tool_reviews` is `using (true)` — this is hive-wide, not org-scoped. */
export async function getToolDirectory(db: SupabaseClient): Promise<ToolCategoryGroup[]> {
  const { data, error } = await db.from('tools').select(TOOL_SELECT)
  if (error) throw new Error(`getToolDirectory: ${error.message}`)
  return buildToolDirectory((data ?? []).map(mapToolRow))
}

export type ToolOption = { id: string; name: string; category: string }

/** The lightweight list the contribute form's tool picker needs — no
 *  reviews, just enough to label and group the options. */
export async function getToolOptions(db: SupabaseClient): Promise<ToolOption[]> {
  const { data, error } = await db
    .from('tools')
    .select('id, name, category')
    .order('name')
  if (error) throw new Error(`getToolOptions: ${error.message}`)
  return (data ?? []) as ToolOption[]
}

export type MyToolReview = {
  id: string
  rating: number
  use_case: string | null
  good_for: string | null
  bad_for: string | null
  tips_and_tricks: string | null
}

/** The signed-in user's own tool reviews, keyed by `tool_id` — what
 *  ToolReviewForm (Task 4) needs to tell whether selecting a tool is a
 *  fresh review or an edit, and what to pre-fill if it's the latter. `id` is
 *  carried through so the form can echo it back as a hidden field —
 *  submitToolReview uses it to confirm a submission that would overwrite an
 *  existing review actually saw that review first (see the check above the
 *  upsert in app/(app)/contribute/actions.ts). Scoped to `created_by =
 *  userId`: fetching every review and filtering in the browser would ship
 *  other people's review text to the client for no reason. */
export async function getMyToolReviews(
  db: SupabaseClient,
  userId: string,
): Promise<Record<string, MyToolReview | undefined>> {
  const { data, error } = await db
    .from('tool_reviews')
    .select('id, tool_id, rating, use_case, good_for, bad_for, tips_and_tricks')
    .eq('created_by', userId)
  if (error) throw new Error(`getMyToolReviews: ${error.message}`)

  return Object.fromEntries(
    (data ?? []).map((row) => [
      row.tool_id as string,
      {
        id: row.id as string,
        rating: Number(row.rating),
        use_case: row.use_case as string | null,
        good_for: row.good_for as string | null,
        bad_for: row.bad_for as string | null,
        tips_and_tricks: row.tips_and_tricks as string | null,
      },
    ]),
  )
}
