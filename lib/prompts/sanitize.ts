import type { Brief } from './schemas'

/**
 * Strips citations the model invented.
 *
 * Brief citations were previously not checked at all — chat runs every
 * [[pb:id]] marker through remarkCitations (lib/markdown/cite.ts), but the
 * brief path only Zod-checked that playbook_id was a string, so a
 * hallucinated id rendered as a live source link.
 *
 * Two different remedies, because the sections make different claims:
 *  - hive_learnings asserts that a named person did something. A point that
 *    cannot be traced to an injected playbook is a fabrication about someone's
 *    experience, so it is dropped outright — including an uncited one.
 *  - avoid and first_moves are advice that stands on its own. Only the
 *    attribution was invented, so the point survives as general practice.
 */
export function sanitizeBriefCitations(brief: Brief, allowedIds: string[]): Brief {
  const allowed = new Set(allowedIds)
  const cited = (id: string) => id !== '' && allowed.has(id)

  return {
    ...brief,
    first_moves: brief.first_moves.map((m) =>
      cited(m.playbook_id) ? m : { ...m, playbook_id: '' },
    ),
    hive_learnings: brief.hive_learnings.filter((p) => cited(p.playbook_id)),
    avoid: brief.avoid.map((p) => (cited(p.playbook_id) ? p : { ...p, playbook_id: '' })),
  }
}
