import { describe, expect, it } from 'vitest'
import { bearerFromUrl, connectCommand, connectUrl, mcpEndpoint } from '@/lib/mcp/connect'

describe('mcpEndpoint', () => {
  it('appends the route path', () => {
    expect(mcpEndpoint('https://example.com')).toBe('https://example.com/api/mcp')
  })

  // A doubled slash would 404 against a route that matches exactly, and a
  // pasted base URL very often carries a trailing slash.
  it('does not double the slash when the base URL has one', () => {
    expect(mcpEndpoint('https://example.com/')).toBe('https://example.com/api/mcp')
    expect(mcpEndpoint('https://example.com///')).toBe('https://example.com/api/mcp')
  })

  it('tolerates surrounding whitespace', () => {
    expect(mcpEndpoint('  https://example.com  ')).toBe('https://example.com/api/mcp')
  })

  it('works for a local dev origin', () => {
    expect(mcpEndpoint('http://localhost:3000')).toBe('http://localhost:3000/api/mcp')
  })
})

describe('connectCommand', () => {
  const cmd = connectCommand('https://example.com', 'pbk_abc123')

  it('names the server gtm, matching .mcp.json', () => {
    expect(cmd).toContain(' gtm ')
  })

  it('uses the http transport', () => {
    expect(cmd).toContain('--transport http')
  })

  it('carries the token as a bearer header', () => {
    expect(cmd).toContain('--header "Authorization: Bearer pbk_abc123"')
  })

  // Quoted so a shell cannot split them, and so the header survives paste.
  it('quotes both the url and the header', () => {
    expect(cmd).toContain('"https://example.com/api/mcp"')
    expect(cmd).toContain('"Authorization: Bearer pbk_abc123"')
  })

  it('is a single line, so it pastes as one command', () => {
    expect(cmd).not.toContain('\n')
  })
})

describe('connectUrl', () => {
  it('is the endpoint with the token as a query parameter', () => {
    expect(connectUrl('https://example.com', 'pbk_abc123')).toBe(
      'https://example.com/api/mcp?token=pbk_abc123',
    )
  })

  it('normalizes the base URL the same way the command does', () => {
    expect(connectUrl('  https://example.com/  ', 'pbk_abc123')).toBe(
      'https://example.com/api/mcp?token=pbk_abc123',
    )
  })

  it('escapes a token so it cannot alter the query string', () => {
    expect(connectUrl('https://example.com', 'pbk_a&b=c')).toBe(
      'https://example.com/api/mcp?token=pbk_a%26b%3Dc',
    )
  })
})

// The route builds its credential from this, so a round trip failing here is
// the Desktop connector failing to authenticate at all.
describe('bearerFromUrl', () => {
  it('round-trips a token out of a connector URL', () => {
    expect(bearerFromUrl(connectUrl('https://example.com', 'pbk_abc123'))).toBe(
      'Bearer pbk_abc123',
    )
  })

  it('decodes an escaped token back to what was minted', () => {
    expect(bearerFromUrl(connectUrl('https://example.com', 'pbk_a&b=c'))).toBe(
      'Bearer pbk_a&b=c',
    )
  })

  it('is null when there is no token parameter', () => {
    expect(bearerFromUrl('https://example.com/api/mcp')).toBeNull()
  })

  // An empty or whitespace parameter must not become the string "Bearer ",
  // which hashApiToken would then be asked to reject rather than never seeing.
  it('is null for an empty or blank token', () => {
    expect(bearerFromUrl('https://example.com/api/mcp?token=')).toBeNull()
    expect(bearerFromUrl('https://example.com/api/mcp?token=%20%20')).toBeNull()
  })

  it('is null rather than throwing on an unparseable URL', () => {
    expect(bearerFromUrl('not a url')).toBeNull()
  })
})
