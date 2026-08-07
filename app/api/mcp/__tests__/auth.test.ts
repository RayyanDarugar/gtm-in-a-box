import { describe, expect, it, vi, beforeEach } from 'vitest'

/**
 * proxy.ts excludes /api/mcp from its cookie-session check, because MCP
 * clients authenticate with a bearer token. That makes the route's own check
 * the ONLY thing between an anonymous request and the tools, so these tests
 * are load-bearing rather than a formality.
 */
const resolveIdentity = vi.fn()
vi.mock('@/lib/mcp/identity', () => ({ resolveIdentity }))

// The route builds one once an identity resolves. Stubbed so these tests need
// no Supabase environment — they are about the 401 boundary, nothing else.
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => ({ from: () => ({}) }) }))

const { POST } = await import('@/app/api/mcp/route')

const IDENTITY = {
  profileId: 'profile-a',
  orgId: 'org-a',
  displayName: 'Test Founder',
  email: 'test@example.com',
}

function post(headers: Record<string, string> = {}) {
  return POST(
    new Request('https://example.com/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    }),
  )
}

describe('POST /api/mcp', () => {
  beforeEach(() => {
    resolveIdentity.mockReset()
  })

  it('rejects a request with no authorization header', async () => {
    resolveIdentity.mockResolvedValue(null)
    expect((await post()).status).toBe(401)
  })

  it('rejects a token that resolves to nobody', async () => {
    resolveIdentity.mockResolvedValue(null)
    expect((await post({ authorization: 'Bearer pbk_nope' })).status).toBe(401)
  })

  it('never reaches the handler when identity resolution fails', async () => {
    resolveIdentity.mockResolvedValue(null)
    const res = await post({ authorization: 'Bearer pbk_nope' })
    // A 401 body, not an MCP protocol response — proving we returned before
    // the handler ran rather than letting it answer.
    expect(await res.json()).toEqual({ error: 'unauthorized' })
  })

  it('passes the authorization header through to resolveIdentity verbatim', async () => {
    resolveIdentity.mockResolvedValue(null)
    await post({ authorization: 'Bearer pbk_abc' })
    expect(resolveIdentity).toHaveBeenCalledWith('Bearer pbk_abc')
  })

  it('does not reject a resolved identity with 401', async () => {
    resolveIdentity.mockResolvedValue(IDENTITY)
    expect((await post({ authorization: 'Bearer pbk_good' })).status).not.toBe(401)
  })
})
