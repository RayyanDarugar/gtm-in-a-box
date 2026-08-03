import { describe, expect, it } from 'vitest'
import { MOTIONS, STAGES, COMPANY_TYPES } from '@/lib/types'

describe('taxonomy constants', () => {
  it('defines every motion seen in the source sheet', () => {
    const slugs = MOTIONS.map((m) => m.slug).sort()
    expect(slugs).toEqual([
      'all',
      'channel-partnership-led',
      'event-field-marketing',
      'foundational',
      'founder-sales-led',
      'inbound-content-led',
      'internal-enablement-ops',
      'other',
      'outbound-sales-led',
      'plg-self-serve',
    ])
  })

  it('defines the four stages and four company types', () => {
    expect(STAGES).toHaveLength(4)
    expect(COMPANY_TYPES).toHaveLength(4)
  })

  it('gives every motion a human label', () => {
    for (const m of MOTIONS) expect(m.label.length).toBeGreaterThan(0)
  })
})
