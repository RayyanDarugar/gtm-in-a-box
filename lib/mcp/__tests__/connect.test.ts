import { describe, expect, it } from 'vitest'
import { connectCommand, mcpEndpoint } from '@/lib/mcp/connect'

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
