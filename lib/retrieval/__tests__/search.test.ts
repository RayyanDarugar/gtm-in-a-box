import { describe, expect, it } from 'vitest'
import { searchLibrary, type PlaybookSearchRow } from '@/lib/retrieval/search'
import type { JtbdSummary } from '@/lib/retrieval/jtbd'

function jtbd(overrides: Partial<JtbdSummary>): JtbdSummary {
  return {
    id: 'j1',
    slug: 'icp-definition',
    title: 'ICP definition and segmentation',
    so_that: 'we know exactly who to sell to',
    stage_group: 'Foundation',
    sort_order: 1,
    guide_md: null,
    playbook_count: 1,
    top_confidence: 'directional',
    motions: [],
    ...overrides,
  }
}

function playbook(overrides: Partial<PlaybookSearchRow>): PlaybookSearchRow {
  return {
    id: 'pb1',
    jtbd_id: 'j1',
    one_sentence: 'Ran cold email outreach to design partners.',
    use_when: null,
    motion_raw: null,
    motions: [],
    ...overrides,
  }
}

describe('searchLibrary', () => {
  it('returns every jtbd, unmatched, when the query is empty', () => {
    const jtbds = [jtbd({}), jtbd({ id: 'j2', slug: 'other' })]
    const results = searchLibrary(jtbds, [], '')
    expect(results).toHaveLength(2)
    expect(results.every((r) => r.matchedPlaybookCount === 0)).toBe(true)
  })

  it('matches on jtbd title', () => {
    const results = searchLibrary([jtbd({})], [], 'segmentation')
    expect(results).toHaveLength(1)
  })

  it('matches on jtbd so_that', () => {
    const results = searchLibrary([jtbd({})], [], 'sell to')
    expect(results).toHaveLength(1)
  })

  it('is case-insensitive', () => {
    const results = searchLibrary([jtbd({})], [], 'ICP DEFINITION')
    expect(results).toHaveLength(1)
  })

  it('requires all terms to match, in any order', () => {
    const pb = playbook({ one_sentence: 'Outreach via cold email to founders.' })
    expect(searchLibrary([jtbd({})], [pb], 'email cold')).toHaveLength(1)
    expect(searchLibrary([jtbd({})], [pb], 'cold email warm')).toHaveLength(0)
  })

  it('matches a jtbd via a playbook even when the jtbd text itself does not match', () => {
    const notMatchingJtbd = jtbd({ title: 'Website and landing pages', so_that: 'convert visitors' })
    const pb = playbook({ jtbd_id: 'j1', one_sentence: 'Cold email sequence for outbound.' })
    const results = searchLibrary([notMatchingJtbd], [pb], 'cold email')
    expect(results).toHaveLength(1)
    expect(results[0].matchedPlaybookCount).toBe(1)
  })

  it('matches on motion_raw and on motion labels resolved from slugs', () => {
    const byRaw = playbook({ motion_raw: 'Outbound-Sales-led' })
    expect(searchLibrary([jtbd({})], [byRaw], 'outbound-sales-led')).toHaveLength(1)

    const bySlug = playbook({ motion_raw: null, motions: ['plg-self-serve'] })
    expect(searchLibrary([jtbd({})], [bySlug], 'self-serve')).toHaveLength(1)
  })

  it('matches on use_when', () => {
    const pb = playbook({ one_sentence: 'x', use_when: 'you already have 5 design partners' })
    expect(searchLibrary([jtbd({})], [pb], 'design partners')).toHaveLength(1)
  })

  it('excludes jtbds with no matching text at all', () => {
    const results = searchLibrary([jtbd({})], [playbook({})], 'positioning')
    expect(results).toHaveLength(0)
  })

  it('counts only the matching playbooks for a jtbd, not all of them', () => {
    const matching = playbook({ id: 'pb1', one_sentence: 'cold email outreach' })
    const notMatching = playbook({ id: 'pb2', one_sentence: 'warm intro from investor' })
    const results = searchLibrary([jtbd({})], [matching, notMatching], 'cold email')
    expect(results[0].matchedPlaybookCount).toBe(1)
  })

  it('preserves jtbd input order in the results', () => {
    const j1 = jtbd({ id: 'j1', title: 'Positioning and messaging', so_that: 'x' })
    const j2 = jtbd({ id: 'j2', title: 'ICP definition and segmentation', so_that: 'x' })
    const results = searchLibrary([j1, j2], [], 'a')
    expect(results.map((r) => r.jtbd.id)).toEqual(['j1', 'j2'])
  })
})
