import { describe, expect, it } from 'vitest'
import { needsEmailBackfill } from '@/lib/contribute/contributor'

describe('needsEmailBackfill', () => {
  it('backfills a contributor row created before email was recorded', () => {
    expect(needsEmailBackfill({ email: null }, 'founder@example.com')).toBe(true)
  })

  it('does not touch a row that already has an email', () => {
    expect(needsEmailBackfill({ email: 'old@example.com' }, 'new@example.com')).toBe(false)
  })

  // The row is the contributor's identity across the whole hive. An empty
  // string is the shape a bad import leaves behind, and it is just as broken
  // for a mailto: link as null is.
  it('treats an empty string as missing', () => {
    expect(needsEmailBackfill({ email: '' }, 'founder@example.com')).toBe(true)
  })

  it('treats a whitespace-only email as missing', () => {
    expect(needsEmailBackfill({ email: '   ' }, 'founder@example.com')).toBe(true)
  })

  // Supabase's user.email is typed as optional. Writing null over null is a
  // pointless round-trip to the database.
  it('is false when we have no email to write', () => {
    expect(needsEmailBackfill({ email: null }, null)).toBe(false)
    expect(needsEmailBackfill({ email: null }, undefined as unknown as null)).toBe(false)
    expect(needsEmailBackfill({ email: null }, '  ')).toBe(false)
  })
})
