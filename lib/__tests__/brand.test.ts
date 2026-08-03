import { describe, expect, it } from 'vitest'
import { CONFIDENCE_ORDER, CONFIDENCE_TOKENS } from '@/lib/brand'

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
