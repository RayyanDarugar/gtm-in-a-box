/** The buckets the tool directory (and its sidebar section) groups tools
 *  under. Fixed and closed, unlike `stage_group` on jtbd — there is no
 *  proposal flow for a new one, so the sidebar can always render all nine
 *  rather than only the ones with data. */
export const TOOL_CATEGORY_OPTIONS = [
  'CRM & sales engagement',
  'Marketing automation & email',
  'Advertising & paid media',
  'Analytics & attribution',
  'Data, enrichment & intent',
  'Content, SEO & social',
  'Scheduling & meetings',
  'Community & support',
  'Other',
] as const

export type ToolCategory = (typeof TOOL_CATEGORY_OPTIONS)[number]

/** Whole stars, then an optional half, then the numeral — plain text so it
 *  can live inside a native `<option>`, which cannot render markup. */
export function formatRatingLabel(rating: number): string {
  const whole = Math.floor(rating)
  const half = rating % 1 !== 0
  return `${'★'.repeat(whole)}${half ? '½' : ''} — ${rating.toFixed(1)}`
}

/** Every rating a review can carry: 0.5 through 5.0 in half-star steps. */
export const RATING_OPTIONS = Array.from({ length: 10 }, (_, i) => (i + 1) / 2)
