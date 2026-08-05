import { describe, expect, it } from 'vitest'
import { groupBandCounts } from '@/lib/retrieval/shell'

describe('groupBandCounts', () => {
  it('counts jobs per band', () => {
    const out = groupBandCounts([
      { stage_group: 'Foundation' },
      { stage_group: 'Foundation' },
      { stage_group: 'Demand' },
    ])
    expect(out).toEqual([
      { band: 'Foundation', count: 2 },
      { band: 'Demand', count: 1 },
    ])
  })

  // Canonical order, not insertion order and not alphabetical: the sidebar must
  // read in the same sequence as the library grid.
  it('orders bands canonically regardless of input order', () => {
    const out = groupBandCounts([
      { stage_group: 'Measurement' },
      { stage_group: 'Foundation' },
      { stage_group: 'Pipeline' },
    ])
    expect(out.map((b) => b.band)).toEqual(['Foundation', 'Pipeline', 'Measurement'])
  })

  it('omits bands with no jobs rather than showing a zero', () => {
    const out = groupBandCounts([{ stage_group: 'Foundation' }])
    expect(out).toEqual([{ band: 'Foundation', count: 1 }])
  })

  // A contributed category could carry a band outside the canonical eight.
  // Dropping it silently would hide real jobs, so it sorts to the end instead.
  it('keeps an unrecognised band, after the canonical ones', () => {
    const out = groupBandCounts([
      { stage_group: 'Something New' },
      { stage_group: 'Foundation' },
    ])
    expect(out.map((b) => b.band)).toEqual(['Foundation', 'Something New'])
  })

  it('returns an empty array for no jobs', () => {
    expect(groupBandCounts([])).toEqual([])
  })
})
