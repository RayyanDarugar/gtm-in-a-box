import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The proxy matcher decides which paths get the Supabase session check at all,
 * so everything it exempts is unauthenticated by construction. That makes it an
 * auth boundary, and one nobody would notice breaking: widening it silently
 * turns a guarded page public rather than throwing.
 *
 * The pattern is read out of the source rather than imported. Next requires
 * `config.matcher` to be a statically analyzable literal — it cannot be an
 * imported constant — so a copy here would be a copy, testing itself. Reading
 * the file is what makes this test guard the value actually shipped.
 */
const source = readFileSync(path.join(import.meta.dirname, '..', 'proxy.ts'), 'utf8')

const matcher = (() => {
  const found = source.match(/matcher:\s*\[\s*'([^']+)'/)
  if (!found) throw new Error('proxy.ts no longer has a single quoted matcher pattern')
  // The file holds escaped source text (`\\.`); JSON.parse resolves it to the
  // string value Next receives (`\.`).
  return new RegExp(`^${JSON.parse(`"${found[1]}"`)}$`)
})()

/** True when proxy() runs for this path — i.e. the path is session-guarded. */
const guarded = (pathname: string) => matcher.test(pathname)

describe('proxy matcher', () => {
  it('guards the app pages', () => {
    for (const p of ['/dashboard', '/account', '/contribute', '/library/icp-definition', '/saved']) {
      expect(guarded(p), `${p} should be session-guarded`).toBe(true)
    }
  })

  it('guards the other API routes, which do authenticate by cookie', () => {
    for (const p of ['/api/brief/abc', '/api/chat', '/api/suggestions', '/api/ingest/save']) {
      expect(guarded(p), `${p} should be session-guarded`).toBe(true)
    }
  })

  it('exempts /api/mcp, which authenticates itself with a bearer token', () => {
    expect(guarded('/api/mcp')).toBe(false)
  })

  // A guarded .well-known 307s to /sign-in, and an MCP client reads that as
  // "OAuth lives here" and fails registration against a service that does not
  // exist. A 404 is what tells it to carry on with the token it already has.
  it('exempts the OAuth discovery paths an MCP client probes', () => {
    for (const p of [
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-protected-resource/api/mcp',
      '/.well-known/oauth-authorization-server',
    ]) {
      expect(guarded(p), `${p} should not redirect to sign-in`).toBe(false)
    }
  })

  // The exemption is a prefix at the root, not a substring anywhere. Otherwise
  // any page could opt itself out of authentication by its own path.
  it('does not exempt a path that merely contains .well-known', () => {
    expect(guarded('/dashboard/.well-known')).toBe(true)
    expect(guarded('/well-known/oauth-protected-resource')).toBe(true)
  })
})
