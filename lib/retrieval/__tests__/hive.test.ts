import { describe, expect, it } from 'vitest'
import { buildHiveEntries, type HiveRow } from '@/lib/retrieval/hive'

const C1 = { id: 'c1', name: 'Thomas Zang', normalized_name: 'thomas zang', email: null, bio: null }
const C2 = { id: 'c2', name: 'Grace McCamy', normalized_name: 'grace mccamy', email: null, bio: null }

function row(over: Partial<HiveRow> = {}): HiveRow {
  return {
    contributor: C1,
    jtbd_title: 'Outbound: list building',
    jtbd_slug: 'outbound-list-building',
    confidence: 'directional',
    ...over,
  }
}

describe('buildHiveEntries', () => {
  it('groups a contributor with a job and counts their playbooks', () => {
    const out = buildHiveEntries([row(), row()])
    expect(out).toHaveLength(1)
    expect(out[0].playbookCount).toBe(2)
    expect(out[0].contributor.name).toBe('Thomas Zang')
  })

  it('keeps the same contributor separate per job', () => {
    const out = buildHiveEntries([
      row(),
      row({ jtbd_slug: 'measurement', jtbd_title: 'Measurement' }),
    ])
    expect(out).toHaveLength(2)
  })

  it('reports the strongest confidence in the group', () => {
    const out = buildHiveEntries([
      row({ confidence: 'unproven' }),
      row({ confidence: 'repeated_successfully' }),
    ])
    expect(out[0].topConfidence).toBe('repeated_successfully')
  })

  it('orders strongest evidence first, then by count', () => {
    const out = buildHiveEntries([
      row({ contributor: C2, jtbd_slug: 'a', jtbd_title: 'A', confidence: 'unproven' }),
      row({ contributor: C1, jtbd_slug: 'b', jtbd_title: 'B', confidence: 'repeated_successfully' }),
    ])
    expect(out[0].contributor.name).toBe('Thomas Zang')
  })

  it('skips rows with no contributor rather than inventing one', () => {
    const out = buildHiveEntries([row({ contributor: null })])
    expect(out).toEqual([])
  })

  it('tolerates a null confidence', () => {
    const out = buildHiveEntries([row({ confidence: null })])
    expect(out[0].topConfidence).toBeNull()
  })
})
