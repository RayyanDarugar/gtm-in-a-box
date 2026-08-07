import { describe, expect, it } from 'vitest'
import { TOKEN_PREFIX, generateApiToken, hashApiToken } from '@/lib/mcp/token'

describe('generateApiToken', () => {
  it('prefixes the token so it is recognisable and greppable', () => {
    expect(generateApiToken().token.startsWith(TOKEN_PREFIX)).toBe(true)
  })

  it('never returns the same token twice', () => {
    const seen = new Set(Array.from({ length: 50 }, () => generateApiToken().token))
    expect(seen.size).toBe(50)
  })

  it('returns a hash that matches hashing the token', () => {
    const { token, hash } = generateApiToken()
    expect(hashApiToken(token)).toBe(hash)
  })

  it('does not leak the token into its own hash', () => {
    const { token, hash } = generateApiToken()
    expect(hash).not.toContain(token.slice(TOKEN_PREFIX.length))
  })
})

describe('hashApiToken', () => {
  // Rejecting on the prefix means a pasted Supabase session JWT costs no
  // database work at all.
  it('rejects anything without the prefix before hashing', () => {
    expect(hashApiToken('eyJhbGciOiJIUzI1NiJ9.abc.def')).toBeNull()
    expect(hashApiToken('')).toBeNull()
    expect(hashApiToken('pbk')).toBeNull()
  })

  it('rejects a bare prefix with nothing after it', () => {
    expect(hashApiToken(TOKEN_PREFIX)).toBeNull()
  })

  it('is stable for the same token', () => {
    const { token } = generateApiToken()
    expect(hashApiToken(token)).toBe(hashApiToken(token))
  })

  it('produces a 64-character hex digest', () => {
    const { token } = generateApiToken()
    expect(hashApiToken(token)).toMatch(/^[0-9a-f]{64}$/)
  })
})
