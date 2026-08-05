import { describe, expect, it } from 'vitest'
import { BAND_ACCENTS, CONFIDENCE_ORDER, CONFIDENCE_TOKENS, bandAccent } from '@/lib/brand'

describe('confidence tokens', () => {
  it('covers every confidence level', () => {
    expect(Object.keys(CONFIDENCE_TOKENS).sort()).toEqual(
      ['directional', 'repeated_successfully', 'unproven', 'validated_once'],
    )
  })

  it('orders weakest to strongest', () => {
    expect(CONFIDENCE_ORDER).toEqual([
      'unproven',
      'directional',
      'validated_once',
      'repeated_successfully',
    ])
  })

  it('maps every level to a defined CSS variable name', () => {
    for (const token of Object.values(CONFIDENCE_TOKENS)) {
      expect(token.varName).toMatch(/^--confidence-/)
      expect(token.label.length).toBeGreaterThan(0)
    }
  })
})

describe('bandAccent', () => {
  it('always returns one of the defined accents', () => {
    expect(BAND_ACCENTS).toContain(bandAccent('Foundation'))
    expect(BAND_ACCENTS).toContain(bandAccent('Some proposed band'))
  })

  it('is stable for the same band name', () => {
    expect(bandAccent('Pipeline')).toBe(bandAccent('Pipeline'))
  })

  it('gives different canonical bands different accents at least sometimes', () => {
    // Not a strict pigeonhole check — just guards against a hash that
    // collapses every input to the same accent.
    const accents = new Set(
      ['Foundation', 'Discovery', 'Presence', 'Demand', 'Pipeline', 'Partnerships', 'Operations', 'Measurement']
        .map(bandAccent),
    )
    expect(accents.size).toBeGreaterThan(1)
  })
})
