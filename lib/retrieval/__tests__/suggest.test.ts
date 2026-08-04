import { describe, expect, it } from 'vitest'
import { rankCandidates } from '@/lib/retrieval/suggest'
import type { JtbdSummary } from '@/lib/retrieval/jtbd'
import type { Org } from '@/lib/types'

function j(over: Partial<JtbdSummary>): JtbdSummary {
  return {
    id: 'x', slug: 'x', title: 'X', so_that: '', stage_group: 'Foundation',
    sort_order: 1, guide_md: null, playbook_count: 1, top_confidence: 'directional',
    ...over,
  }
}

const org: Org = {
  id: 'o', name: 'N', slug: 'n', description: null, problem_solved: null, icp: null,
  stage: 'pre_idea_concept', company_type: 'b2b_saas', target_motions: [],
  invite_code: 'A',
}

describe('rankCandidates', () => {
  it('drops categories with zero coverage — we cannot suggest what nobody has run', () => {
    const out = rankCandidates(
      [j({ slug: 'empty', playbook_count: 0 }), j({ slug: 'has', playbook_count: 2 })],
      org,
    )
    expect(out.map((c) => c.slug)).toEqual(['has'])
  })

  it('puts earlier stage groups first for an early-stage company', () => {
    const out = rankCandidates(
      [
        j({ slug: 'measure', stage_group: 'Measurement', sort_order: 15 }),
        j({ slug: 'foundation', stage_group: 'Foundation', sort_order: 1 }),
      ],
      org,
    )
    expect(out[0].slug).toBe('foundation')
  })

  it('breaks ties by stronger confidence', () => {
    const out = rankCandidates(
      [
        j({ slug: 'weak', sort_order: 5, top_confidence: 'unproven' }),
        j({ slug: 'strong', sort_order: 5, top_confidence: 'repeated_successfully' }),
      ],
      org,
    )
    expect(out[0].slug).toBe('strong')
  })

  it('returns at most 8 candidates so the ranking call stays cheap', () => {
    const many = Array.from({ length: 15 }, (_, i) =>
      j({ slug: `s${i}`, sort_order: i + 1 }),
    )
    expect(rankCandidates(many, org).length).toBeLessThanOrEqual(8)
  })

  it('is deterministic', () => {
    const input = [j({ slug: 'a', sort_order: 2 }), j({ slug: 'b', sort_order: 1 })]
    expect(rankCandidates(input, org).map((c) => c.slug)).toEqual(
      rankCandidates(input, org).map((c) => c.slug),
    )
  })

  it('does not mutate the caller array', () => {
    const input = [j({ slug: 'a', sort_order: 2 }), j({ slug: 'b', sort_order: 1 })]
    const before = input.map((c) => c.slug)
    rankCandidates(input, org)
    expect(input.map((c) => c.slug)).toEqual(before)
  })
})
