import { describe, expect, it, vi, beforeEach } from 'vitest'

/**
 * The Tier 2 gate, driven through the real route.
 *
 * Every mutation module is mocked so each case can assert the mutation **was
 * never called** — not merely that an error came back. A tool that forgot
 * assertConfirmed would still error for some other reason and pass a weaker
 * test; it cannot pass this one.
 */
const createPlaybook = vi.fn()
const updatePlaybook = vi.fn()
const publishDraft = vi.fn()
const addOrgContext = vi.fn()
const removeOrgContext = vi.fn()
const upsertToolReview = vi.fn()
const findMyToolReview = vi.fn()

vi.mock('@/lib/mcp/identity', () => ({
  resolveIdentity: vi.fn().mockResolvedValue({
    profileId: 'profile-a', orgId: 'org-a', displayName: 'T', email: 't@e.com',
  }),
}))

vi.mock('@/lib/contribute/write', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createPlaybook,
  updatePlaybook,
  publishDraft,
}))

vi.mock('@/lib/contribute/tool-write', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  upsertToolReview,
  findMyToolReview,
}))

vi.mock('@/lib/mcp/scope', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  addOrgContext,
  removeOrgContext,
}))

// Records deletes so discard_draft can be checked the same way.
const deleted = vi.fn()
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => {
    const b: Record<string, unknown> = {
      select: () => b, delete: () => { deleted(); return b }, eq: () => b,
      // review_tool looks the tool's name up to build its confirm summary.
      maybeSingle: () => ({
        then: (r: (v: unknown) => unknown) =>
          Promise.resolve(r({ data: { id: 'tool-1', name: 'Apollo' }, error: null })),
      }),
      then: (r: (v: unknown) => unknown) => Promise.resolve(r({ data: [], error: null })),
    }
    return { from: () => b }
  },
}))

const { POST } = await import('@/app/api/mcp/route')

const ID = '11111111-1111-4111-8111-111111111111'

async function callTool(name: string, args: Record<string, unknown>) {
  const res = await POST(
    new Request('https://x/api/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: 'Bearer pbk_valid',
      },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args },
      }),
    }),
  )
  const text = await res.text()
  const line = text.split('\n').find((l) => l.startsWith('data: '))
  const payload = JSON.parse(line!.slice('data: '.length))
  const block = payload.result?.content?.[0]
  return { isError: payload.result?.isError === true, text: block?.text ?? '' }
}

/** Arguments valid in every respect EXCEPT the missing confirm: true, so the
 *  gate is the only thing that can reject them. */
const TIER_2: [string, Record<string, unknown>, string, () => void][] = [
  ['publish_strategy', { strategyId: ID },
   'publish this draft into the shared library', () => expect(publishDraft).not.toHaveBeenCalled()],
  ['discard_draft', { strategyId: ID },
   'discard this draft permanently', () => expect(deleted).not.toHaveBeenCalled()],
  ['add_org_context', { label: 'Positioning', text: 'How we sell.' },
   're-sent, uncached', () => expect(addOrgContext).not.toHaveBeenCalled()],
  ['remove_org_context', { documentId: ID },
   'permanently remove this document', () => expect(removeOrgContext).not.toHaveBeenCalled()],
  // A brand-new tool needs no lookup, so this row exercises the gate without
  // depending on findMyToolReview at all.
  ['review_tool',
   { newTool: { name: 'Apollo', category: 'Data, enrichment & intent' }, rating: 4 },
   'add "Apollo" to the shared tool directory',
   () => expect(upsertToolReview).not.toHaveBeenCalled()],
  ['delete_my_tool_review', { reviewId: ID },
   'permanently delete this review of yours',
   () => expect(deleted).not.toHaveBeenCalled()],
]

describe('Tier 2 tools refuse without confirm', () => {
  beforeEach(() => {
    for (const m of [createPlaybook, updatePlaybook, publishDraft, addOrgContext, removeOrgContext, upsertToolReview, findMyToolReview, deleted]) {
      m.mockReset()
    }
  })

  it.each(TIER_2)('%s refuses and mutates nothing', async (name, args, fragment, assertUntouched) => {
    const { isError, text } = await callTool(name, args)
    expect(isError, `${name} should have errored`).toBe(true)
    expect(text).toContain('Not confirmed')
    // The tool's OWN summary, so a pass cannot come from an unrelated error
    // that happens to mention confirmation.
    expect(text).toContain(fragment)
    expect(text).toContain('confirm: true')
    assertUntouched()
  })
})

describe('update_draft_strategy cannot publish', () => {
  beforeEach(() => {
    updatePlaybook.mockReset()
    updatePlaybook.mockResolvedValue({ ok: true, playbookId: ID })
  })

  // Every marker cleared and a real confidence — the exact shape that
  // publishes through the web form. This is the test that fails if anyone
  // later moves the status decision back inside the shared write function.
  it('forces needs_review however complete the content is', async () => {
    await callTool('update_draft_strategy', {
      strategyId: ID,
      jtbd_id: ID,
      one_sentence: 'How we ran design partner interviews',
      what_we_tried: 'Six interviews over two weeks, all recorded.',
      what_worked: 'Recording them and sharing clips.',
      evidence: 'Three converted to paid.',
      confidence: 'repeated_successfully',
    })
    expect(updatePlaybook).toHaveBeenCalledTimes(1)
    expect(updatePlaybook.mock.calls[0][4]).toBe('needs_review')
  })
})

describe('Tier 1 tools are not gated', () => {
  it('create_draft_strategy needs no confirmation', async () => {
    createPlaybook.mockResolvedValue({ ok: true, playbookId: ID })
    const { isError } = await callTool('create_draft_strategy', {
      jtbd_id: ID,
      one_sentence: 'How we ran design partner interviews',
      what_we_tried: 'Six interviews over two weeks.',
    })
    expect(isError).toBe(false)
    expect(createPlaybook).toHaveBeenCalledTimes(1)
  })

  // The invariant carried over from ingestion: never born published.
  it('create_draft_strategy always writes needs_review', async () => {
    createPlaybook.mockResolvedValue({ ok: true, playbookId: ID })
    await callTool('create_draft_strategy', {
      jtbd_id: ID,
      one_sentence: 'x',
      what_we_tried: 'y',
      confidence: 'repeated_successfully',
    })
    expect(createPlaybook.mock.calls[0][3]).toBe('needs_review')
  })
})


describe('review_tool warns about what it would overwrite', () => {
  beforeEach(() => {
    upsertToolReview.mockReset()
    findMyToolReview.mockReset()
  })

  // The confirmation is the only thing standing between an agent and prose the
  // founder wrote months ago, so it has to say which case this is rather than
  // asking generically.
  it('says REPLACE when a review of that tool already exists', async () => {
    findMyToolReview.mockResolvedValue({ ok: true, reviewId: 'existing-review' })
    const { isError, text } = await callTool('review_tool', { toolId: ID, rating: 4 })
    expect(isError).toBe(true)
    expect(text).toContain('REPLACE your existing review')
    expect(text).toContain('cannot be recovered')
    expect(upsertToolReview).not.toHaveBeenCalled()
  })

  it('says publish when there is no existing review to lose', async () => {
    findMyToolReview.mockResolvedValue({ ok: true, reviewId: null })
    const { isError, text } = await callTool('review_tool', { toolId: ID, rating: 4 })
    expect(isError).toBe(true)
    expect(text).toContain('publish your review')
    expect(text).not.toContain('REPLACE')
  })
})

describe('review_tool argument validation', () => {
  it('refuses both toolId and newTool', async () => {
    const { isError } = await callTool('review_tool', {
      toolId: ID,
      newTool: { name: 'Apollo', category: 'Other' },
      rating: 4,
      confirm: true,
    })
    expect(isError).toBe(true)
  })

  it('refuses neither', async () => {
    const { isError } = await callTool('review_tool', { rating: 4, confirm: true })
    expect(isError).toBe(true)
  })

  it('refuses a rating that is not a half-star step', async () => {
    const { isError } = await callTool('review_tool', {
      toolId: ID, rating: 4.3, confirm: true,
    })
    expect(isError).toBe(true)
  })
})
