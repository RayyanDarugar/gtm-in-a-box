import { describe, expect, it } from 'vitest'
import { groupBandCounts, buildTurns } from '@/lib/retrieval/shell'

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

describe('buildTurns', () => {
  it('keeps a citation whose playbook is still published', () => {
    const out = buildTurns(
      [{ role: 'assistant', content: 'see [1]', citations: ['pb-1'] }],
      { 'pb-1': 'building-pipeline' },
    )
    expect(out).toEqual([
      {
        role: 'assistant',
        content: 'see [1]',
        validIds: ['pb-1'],
        slugById: { 'pb-1': 'building-pipeline' },
      },
    ])
  })

  it('drops a stored id that has no slug — unpublished, quarantined, or deleted', () => {
    const out = buildTurns(
      [{ role: 'assistant', content: 'see [1]', citations: ['pb-gone'] }],
      {},
    )
    expect(out[0].validIds).toEqual([])
  })

  it('treats null citations as no citations rather than throwing', () => {
    const out = buildTurns(
      [{ role: 'assistant', content: 'no sources here', citations: null }],
      { 'pb-1': 'building-pipeline' },
    )
    expect(out[0].validIds).toEqual([])
  })

  it('treats a non-array citations value as no citations rather than throwing', () => {
    const out = buildTurns(
      [{ role: 'assistant', content: 'weird row', citations: 'pb-1' }],
      { 'pb-1': 'building-pipeline' },
    )
    expect(out[0].validIds).toEqual([])
  })

  it('ignores non-string entries mixed into a citations array', () => {
    const out = buildTurns(
      [{ role: 'assistant', content: 'mixed bag', citations: ['pb-1', 42, null, { id: 'pb-2' }] }],
      { 'pb-1': 'building-pipeline', 'pb-2': 'finding-champions' },
    )
    expect(out[0].validIds).toEqual(['pb-1'])
  })

  it('keeps validIds scoped per turn — one message cannot inherit another\'s citations', () => {
    const out = buildTurns(
      [
        { role: 'user', content: 'how do I run outbound?', citations: null },
        { role: 'assistant', content: 'answer one [1]', citations: ['pb-1'] },
        { role: 'user', content: 'and pricing?', citations: null },
        { role: 'assistant', content: 'answer two [2]', citations: ['pb-2'] },
      ],
      { 'pb-1': 'building-pipeline', 'pb-2': 'finding-champions' },
    )
    expect(out.map((t) => t.validIds)).toEqual([[], ['pb-1'], [], ['pb-2']])
  })
})
