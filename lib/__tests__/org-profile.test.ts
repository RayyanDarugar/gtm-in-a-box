import { describe, expect, it } from 'vitest'
import { parseCompanySettings, parseOnboarding } from '@/lib/org-profile'

function fd(entries: [string, string][]): FormData {
  const f = new FormData()
  for (const [k, v] of entries) f.append(k, v)
  return f
}

describe('parseOnboarding', () => {
  it('collects multi-select motions', () => {
    const parsed = parseOnboarding(
      fd([
        ['description', 'LLM observability'],
        ['target_motions', 'plg-self-serve'],
        ['target_motions', 'inbound-content-led'],
      ]),
    )
    expect(parsed.target_motions).toEqual(['plg-self-serve', 'inbound-content-led'])
  })

  it('accepts a sparse profile — everything but the org is optional', () => {
    const parsed = parseOnboarding(fd([]))
    expect(parsed.description).toBeNull()
    expect(parsed.stage).toBeNull()
    expect(parsed.target_motions).toEqual([])
  })

  it('rejects a stage value that is not in the enum', () => {
    expect(parseOnboarding(fd([['stage', 'series_z']])).stage).toBeNull()
  })

  it('rejects a motion slug that is not in the taxonomy', () => {
    expect(parseOnboarding(fd([['target_motions', 'not-a-motion']])).target_motions).toEqual([])
  })

  it('trims free text and treats blank as null', () => {
    expect(parseOnboarding(fd([['icp', '   ']])).icp).toBeNull()
    expect(parseOnboarding(fd([['icp', '  Platform engineers ']])).icp).toBe(
      'Platform engineers',
    )
  })
})

describe('parseCompanySettings', () => {
  it('carries every onboarding field plus a trimmed name', () => {
    const parsed = parseCompanySettings(
      fd([
        ['name', '  Acme Inc  '],
        ['description', 'LLM observability'],
        ['target_motions', 'plg-self-serve'],
      ]),
    )
    expect(parsed.name).toBe('Acme Inc')
    expect(parsed.description).toBe('LLM observability')
    expect(parsed.target_motions).toEqual(['plg-self-serve'])
  })

  it('returns an empty string, not null, for a missing name', () => {
    expect(parseCompanySettings(fd([])).name).toBe('')
  })
})
