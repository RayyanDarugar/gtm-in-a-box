import { describe, expect, it } from 'vitest'
import { resolveScope } from '@/lib/view-scope'

describe('resolveScope', () => {
  it('resolves the literal "mine"', () => {
    expect(resolveScope('mine')).toBe('mine')
  })

  it('falls back to company for anything else', () => {
    expect(resolveScope(undefined)).toBe('company')
    expect(resolveScope('company')).toBe('company')
    expect(resolveScope('Mine')).toBe('company')
    expect(resolveScope(['mine'])).toBe('company')
  })
})
