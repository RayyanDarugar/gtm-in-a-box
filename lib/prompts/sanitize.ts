import type { Brief } from './schemas'

/**
 * Names an entry is allowed to cite/name against — the exact set of ids and
 * contributor names actually injected into the corpus for this call. A
 * plain `{ playbookIds, contributorNames }` object rather than two
 * positional `string[]` args: two same-shaped arrays are easy to pass in the
 * wrong order, and a wrong order here means dropping real content while
 * waving a fabrication through.
 */
export type BriefAllowlist = { playbookIds: string[]; contributorNames: string[] }

/**
 * Normalizes a contributor name for comparison: case-folded, trimmed, and
 * with runs of internal whitespace collapsed to one space. This absorbs the
 * trivial variation the model is likely to introduce when it copies a name
 * out of the corpus (different case, stray spacing) without doing any
 * fuzzy/partial matching. Deliberately not a prefix or substring match: that
 * would let a fabricated "Thomas" ride in on a real "Thomas Zang", or match
 * the wrong contributor when two share a first name. Per the brief for this
 * fix, a missing real name is an acceptable loss; a matched fabrication is
 * not — so matching stays exact-after-normalization only.
 */
function normalizeContributorName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * Strips citations and attributions the model invented.
 *
 * Brief citations were previously not checked at all — chat runs every
 * [[pb:id]] marker through remarkCitations (lib/markdown/cite.ts), but the
 * brief path only Zod-checked that playbook_id was a string, so a
 * hallucinated id rendered as a live source link.
 *
 * Three different remedies, because the sections make different claims:
 *  - hive_learnings asserts that a named person did something. A point that
 *    cannot be traced to an injected playbook is a fabrication about someone's
 *    experience, so it is dropped outright — including an uncited one.
 *  - avoid and first_moves are advice that stands on its own. Only the
 *    attribution was invented, so the point survives as general practice.
 *  - who_to_talk_to names a real person to go contact. There is no "general
 *    practice" fallback for a human who does not exist in the hive — an
 *    entry naming anyone outside the injected contributors is dropped
 *    outright, matching hive_learnings's treatment.
 */
export function sanitizeBriefCitations(brief: Brief, allowed: BriefAllowlist): Brief {
  const allowedIds = new Set(allowed.playbookIds)
  const cited = (id: string) => id !== '' && allowedIds.has(id)
  const allowedContributors = new Set(allowed.contributorNames.map(normalizeContributorName))
  const named = (contributor: string) => allowedContributors.has(normalizeContributorName(contributor))

  return {
    ...brief,
    first_moves: brief.first_moves.map((m) =>
      cited(m.playbook_id) ? m : { ...m, playbook_id: '' },
    ),
    hive_learnings: brief.hive_learnings.filter((p) => cited(p.playbook_id)),
    avoid: brief.avoid.map((p) => (cited(p.playbook_id) ? p : { ...p, playbook_id: '' })),
    who_to_talk_to: brief.who_to_talk_to.filter((w) => named(w.contributor)),
  }
}
