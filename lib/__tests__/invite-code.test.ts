import { describe, expect, it } from 'vitest'
import { generateInviteCode } from '@/lib/invite-code'

describe('generateInviteCode', () => {
  it('returns 8 uppercase alphanumeric characters', () => {
    expect(generateInviteCode()).toMatch(/^[A-Z0-9]{8}$/)
  })

  it('omits characters that are easy to misread aloud', () => {
    const sample = Array.from({ length: 200 }, generateInviteCode).join('')
    expect(sample).not.toMatch(/[O0I1L]/)
  })

  it('is not trivially repeating', () => {
    const codes = new Set(Array.from({ length: 100 }, generateInviteCode))
    expect(codes.size).toBeGreaterThan(90)
  })
})
