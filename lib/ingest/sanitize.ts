import { MOTIONS, type MotionSlug } from '@/lib/types'
import type { Candidate } from './schema'

/**
 * Drops what the model made up.
 *
 * A `jtbd_slug` outside the supplied catalog was never in the model's context,
 * so it cannot be a real choice — the same guarantee sanitizeBriefCitations
 * gives the brief path. A candidate missing a required field is not a play at
 * all: the prompt says to omit it rather than emit a thin one, and this is
 * where that instruction is enforced rather than trusted.
 *
 * Unlike the brief sanitizer there is no downgrade path. A brief's avoid point
 * survives losing its citation because the advice stands alone; a candidate
 * with an unusable category has nowhere to be filed.
 */
export function sanitizeCandidates(candidates: Candidate[], allowedSlugs: string[]): Candidate[] {
  const allowed = new Set(allowedSlugs)
  const motions = new Set<string>(MOTIONS.map((m) => m.slug))

  return candidates
    .filter((c) => allowed.has(c.jtbd_slug))
    .filter((c) => c.one_sentence.trim() !== '' && c.what_we_tried.trim() !== '')
    .map((c) => ({
      ...c,
      motions: c.motions.filter((m): m is MotionSlug => motions.has(m)),
    }))
}
