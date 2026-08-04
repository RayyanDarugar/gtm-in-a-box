import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isAdmin } from '@/lib/contribute/admin'

const ORIGINAL = process.env.ADMIN_EMAILS

afterEach(() => {
  process.env.ADMIN_EMAILS = ORIGINAL
})

describe('isAdmin', () => {
  it('matches an allowlisted email', () => {
    process.env.ADMIN_EMAILS = 'a@example.com,b@example.com'
    expect(isAdmin('b@example.com')).toBe(true)
  })

  it('is case-insensitive and whitespace-tolerant', () => {
    process.env.ADMIN_EMAILS = ' A@Example.com , b@example.com '
    expect(isAdmin('a@example.COM')).toBe(true)
  })

  it('rejects a non-listed email', () => {
    process.env.ADMIN_EMAILS = 'a@example.com'
    expect(isAdmin('c@example.com')).toBe(false)
  })

  it('denies everyone when the allowlist is unset — fail closed, never open', () => {
    delete process.env.ADMIN_EMAILS
    expect(isAdmin('a@example.com')).toBe(false)
  })

  it('denies an empty allowlist', () => {
    process.env.ADMIN_EMAILS = '   '
    expect(isAdmin('a@example.com')).toBe(false)
  })

  it('denies null and undefined', () => {
    process.env.ADMIN_EMAILS = 'a@example.com'
    expect(isAdmin(null)).toBe(false)
    expect(isAdmin(undefined)).toBe(false)
  })
})
