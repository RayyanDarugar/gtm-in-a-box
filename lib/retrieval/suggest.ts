import { confidenceRank } from '@/lib/brand'
import type { JtbdSummary } from './jtbd'
import type { CompanyType, Org, Stage } from '@/lib/types'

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
 * Which stage bands a given company type tends to need soonest. Spec §7.5:
 * a PLG consumer app and an outbound-led B2B SaaS at the same stage should
 * not get an identical shortlist. Deliberately simple and explainable — not
 * an exhaustive model of GTM strategy, just a small nudge.
 */
const COMPANY_TYPE_STAGE_BIAS: Record<CompanyType, string[]> = {
  b2b_saas: ['Pipeline', 'Partnerships'],
  consumer: ['Demand', 'Presence'],
  dev_tool_infra: ['Presence', 'Demand'],
  other: [],
}

function companyTypeBonus(stageGroup: string, companyType: CompanyType | null): 0 | 1 {
  if (!companyType) return 0
  return COMPANY_TYPE_STAGE_BIAS[companyType].includes(stageGroup) ? 1 : 0
}

function motionBonus(categoryMotions: string[], targetMotions: string[]): 0 | 1 {
  if (targetMotions.length === 0) return 0
  return categoryMotions.some((m) => targetMotions.includes(m)) ? 1 : 0
}

/**
 * Deterministic pre-filter. Narrows the library to a short candidate list before
 * the ranking model sees it. No LLM here on purpose — coverage and stage fit are
 * facts, not judgment calls.
 */
export function rankCandidates(jtbds: JtbdSummary[], org: Org): JtbdSummary[] {
  const stage = org.stage ? STAGE_INDEX[org.stage] : 0
  const targetMotions = org.target_motions ?? []

  return [...jtbds]
    .filter((j) => j.playbook_count > 0)
    .sort((a, b) => {
      // Distance from where this company is in its arc.
      const da = Math.abs((GROUP_INDEX[a.stage_group] ?? 0) - stage * 2)
      const db = Math.abs((GROUP_INDEX[b.stage_group] ?? 0) - stage * 2)
      if (da !== db) return da - db

      // Company-type fit: does this category's stage band match where this
      // kind of company (PLG consumer vs. outbound-led B2B SaaS, etc.)
      // typically needs to focus?
      const ctA = companyTypeBonus(a.stage_group, org.company_type)
      const ctB = companyTypeBonus(b.stage_group, org.company_type)
      if (ctA !== ctB) return ctB - ctA

      // Motion fit: does this category have hive experience in a motion this
      // org has told us it cares about?
      const mtA = motionBonus(a.motions, targetMotions)
      const mtB = motionBonus(b.motions, targetMotions)
      if (mtA !== mtB) return mtB - mtA

      const ca = confidenceRank(a.top_confidence)
      const cb = confidenceRank(b.top_confidence)
      if (ca !== cb) return cb - ca

      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order
      return a.slug.localeCompare(b.slug)
    })
    .slice(0, MAX_CANDIDATES)
}
