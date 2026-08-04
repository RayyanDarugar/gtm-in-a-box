import { describe, expect, it } from 'vitest'
import { rankCandidates } from '@/lib/retrieval/suggest'
import type { JtbdSummary } from '@/lib/retrieval/jtbd'
import type { Org } from '@/lib/types'

function j(over: Partial<JtbdSummary>): JtbdSummary {
  return {
    id: 'x', slug: 'x', title: 'X', so_that: '', stage_group: 'Foundation',
    sort_order: 1, guide_md: null, playbook_count: 1, top_confidence: 'directional',
    motions: [],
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

  it('bonuses a category whose stage band fits the org company_type, ahead of the confidence tiebreak', () => {
    const b2bOrg: Org = { ...org, stage: 'scaling', company_type: 'b2b_saas', target_motions: [] }
    // Both categories are equally far from a scaling company's stage (distance 1),
    // so without the company_type signal this would be decided by confidence —
    // and 'measurement' (stronger confidence) would win.
    const out = rankCandidates(
      [
        j({
          slug: 'measurement', stage_group: 'Measurement', sort_order: 1,
          top_confidence: 'repeated_successfully',
        }),
        j({
          slug: 'partnerships', stage_group: 'Partnerships', sort_order: 10,
          top_confidence: 'unproven',
        }),
      ],
      b2bOrg,
    )
    // b2b_saas is biased toward Pipeline/Partnerships work, so 'partnerships'
    // outranks 'measurement' despite weaker confidence and a worse sort_order.
    expect(out[0].slug).toBe('partnerships')
  })

  it('bonuses a category associated with one of the org target_motions, ahead of the confidence tiebreak', () => {
    // company_type 'other' carries no stage bias, isolating the motion signal.
    const outboundOrg: Org = {
      ...org, stage: 'scaling', company_type: 'other',
      target_motions: ['outbound-sales-led'],
    }
    // Same stage_group for both — distance and company_type bonus are equal —
    // so without the motion signal, confidence alone would pick 'no-motion'.
    const out = rankCandidates(
      [
        j({
          slug: 'no-motion', stage_group: 'Operations', sort_order: 1,
          top_confidence: 'repeated_successfully', motions: [],
        }),
        j({
          slug: 'motion-match', stage_group: 'Operations', sort_order: 10,
          top_confidence: 'unproven', motions: ['outbound-sales-led'],
        }),
      ],
      outboundOrg,
    )
    expect(out[0].slug).toBe('motion-match')
  })

  it('a PLG consumer app and an outbound-led B2B SaaS at the same stage get different shortlists', () => {
    // Demand and Partnerships are equidistant (1) from a 'launched_early_traction'
    // company's position, so without the company_type signal these would tie
    // straight through to sort_order/slug and land in the same order for both orgs.
    const jtbds = [
      j({
        slug: 'demand-work', stage_group: 'Demand', sort_order: 1,
        top_confidence: 'directional', motions: ['plg-self-serve'],
      }),
      j({
        slug: 'partnerships-work', stage_group: 'Partnerships', sort_order: 1,
        top_confidence: 'directional', motions: ['outbound-sales-led'],
      }),
    ]
    const plgConsumer: Org = {
      ...org, stage: 'launched_early_traction', company_type: 'consumer',
      target_motions: ['plg-self-serve'],
    }
    const outboundB2b: Org = {
      ...org, stage: 'launched_early_traction', company_type: 'b2b_saas',
      target_motions: ['outbound-sales-led'],
    }
    const plgOrder = rankCandidates(jtbds, plgConsumer).map((c) => c.slug)
    const outboundOrder = rankCandidates(jtbds, outboundB2b).map((c) => c.slug)
    expect(plgOrder).not.toEqual(outboundOrder)
    expect(plgOrder[0]).toBe('demand-work')
    expect(outboundOrder[0]).toBe('partnerships-work')
  })
})
