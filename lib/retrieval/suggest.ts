import { confidenceRank } from '@/lib/brand'
import type { JtbdSummary } from './jtbd'
import type { Org, Stage } from '@/lib/types'

/** How far along a company is, as an index into the stage progression. */
const STAGE_INDEX: Record<Stage, number> = {
  pre_idea_concept: 0,
  early_build_prelaunch: 1,
  launched_early_traction: 2,
  scaling: 3,
}

/** Roughly where each stage band belongs in a company's arc. */
const GROUP_INDEX: Record<string, number> = {
  Foundation: 0,
  Discovery: 1,
  Presence: 2,
  Demand: 3,
  Pipeline: 4,
  Partnerships: 5,
  Operations: 6,
  Measurement: 7,
}

const MAX_CANDIDATES = 8

/**
 * Deterministic pre-filter. Narrows the library to a short candidate list before
 * the ranking model sees it. No LLM here on purpose — coverage and stage fit are
 * facts, not judgment calls.
 */
export function rankCandidates(jtbds: JtbdSummary[], org: Org): JtbdSummary[] {
  const stage = org.stage ? STAGE_INDEX[org.stage] : 0

  return [...jtbds]
    .filter((j) => j.playbook_count > 0)
    .sort((a, b) => {
      // Distance from where this company is in its arc.
      const da = Math.abs((GROUP_INDEX[a.stage_group] ?? 0) - stage * 2)
      const db = Math.abs((GROUP_INDEX[b.stage_group] ?? 0) - stage * 2)
      if (da !== db) return da - db

      const ca = confidenceRank(a.top_confidence)
      const cb = confidenceRank(b.top_confidence)
      if (ca !== cb) return cb - ca

      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order
      return a.slug.localeCompare(b.slug)
    })
    .slice(0, MAX_CANDIDATES)
}
