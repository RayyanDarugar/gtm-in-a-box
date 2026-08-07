import { describe, expect, it } from 'vitest'
import { MAX_ORG_CONTEXT_CHARS } from '@/lib/ingest/extract-text'
import {
  addOrgContext,
  getMyDrafts,
  getOrgContext,
  removeOrgContext,
} from '@/lib/mcp/scope'

/**
 * Records every .eq() and .insert() so a test can assert the scoping filter was
 * actually applied. The returned rows are fixed — the assertion is on the
 * filters, not the data, because a mock that silently ignored filters would
 * pass whether or not the code scoped anything.
 */
type Result = { data?: unknown; error?: { message: string } }

/** Results are consumed in order, because addOrgContext reads before it
 *  writes: a size check that returns rows, then an insert that returns one id. */
function fakeDb(...results: Result[]) {
  const eqs: [string, unknown][] = []
  const inserts: Record<string, unknown>[] = []
  const queue = [...results]
  const builder: Record<string, unknown> = {
    select: () => builder,
    delete: () => builder,
    order: () => builder,
    single: () => builder,
    maybeSingle: () => builder,
    insert: (row: Record<string, unknown>) => {
      inserts.push(row)
      return builder
    },
    eq: (col: string, val: unknown) => {
      eqs.push([col, val])
      return builder
    },
    then: (resolve: (v: unknown) => unknown) => {
      const next = queue.shift() ?? {}
      return Promise.resolve(resolve({ data: next.data ?? [], error: next.error ?? null }))
    },
  }
  return { eqs, inserts, db: { from: () => builder } as never }
}

/** A size-check response holding `chars` characters of existing context. */
const existingContext = (chars: number): Result => ({
  data: [{ extracted_text: 'x'.repeat(chars) }],
})

describe('getMyDrafts', () => {
  it('filters to the calling founder — with RLS bypassed this is the whole guarantee', async () => {
    const { db, eqs } = fakeDb({})
    await getMyDrafts(db, 'profile-a')
    expect(eqs).toContainEqual(['created_by', 'profile-a'])
  })

  it('filters to drafts, so published rows never arrive here', async () => {
    const { db, eqs } = fakeDb({})
    await getMyDrafts(db, 'profile-a')
    expect(eqs).toContainEqual(['status', 'needs_review'])
  })

  it('throws rather than returning an empty list when the read fails', async () => {
    const { db } = fakeDb({ error: { message: 'boom' } })
    await expect(getMyDrafts(db, 'profile-a')).rejects.toThrow(/boom/)
  })
})

describe('getOrgContext', () => {
  it("filters to the calling org — one founder must never read another's context", async () => {
    const { db, eqs } = fakeDb({})
    await getOrgContext(db, 'org-a')
    expect(eqs).toContainEqual(['org_id', 'org-a'])
  })

  it('throws rather than returning an empty list when the read fails', async () => {
    const { db } = fakeDb({ error: { message: 'boom' } })
    await expect(getOrgContext(db, 'org-a')).rejects.toThrow(/boom/)
  })
})

describe('addOrgContext', () => {
  it('stamps the calling org on the row', async () => {
    const { db, inserts } = fakeDb(existingContext(0), { data: { id: 'doc-1' } })
    await addOrgContext(db, 'org-a', { label: 'Positioning', extractedText: 'text' })
    expect(inserts[0]).toMatchObject({ org_id: 'org-a' })
  })

  // kind is NOT NULL with a check constraint of ('upload', 'url'), so omitting
  // it fails at the database rather than in review.
  it('sets a kind that satisfies the check constraint', async () => {
    const { db, inserts } = fakeDb(existingContext(0), { data: { id: 'doc-1' } })
    await addOrgContext(db, 'org-a', { label: 'Positioning', extractedText: 'text' })
    expect(['upload', 'url']).toContain(inserts[0].kind)
  })

  it('scopes the size check to the calling org', async () => {
    const { db, eqs } = fakeDb(existingContext(0), { data: { id: 'doc-1' } })
    await addOrgContext(db, 'org-a', { label: 'x', extractedText: 'y' })
    expect(eqs).toContainEqual(['org_id', 'org-a'])
  })

  it('reports the error rather than throwing when the insert fails', async () => {
    const { db } = fakeDb(existingContext(0), { data: null, error: { message: 'nope' } })
    const result = await addOrgContext(db, 'org-a', { label: 'x', extractedText: 'y' })
    expect(result).toEqual({ ok: false, error: 'nope' })
  })

  it('refuses a document that would pass the org character cap', async () => {
    const { db, inserts } = fakeDb(existingContext(MAX_ORG_CONTEXT_CHARS - 10))
    const result = await addOrgContext(db, 'org-a', { label: 'x', extractedText: 'y'.repeat(50) })
    expect(result.ok).toBe(false)
    // Refused, not truncated: a silently clipped document is worse than a
    // refused one, because the founder cannot tell which half was kept.
    expect(inserts).toHaveLength(0)
  })

  it('allows a document that exactly reaches the cap', async () => {
    const { db, inserts } = fakeDb(existingContext(MAX_ORG_CONTEXT_CHARS - 10), { data: { id: 'doc-1' } })
    const result = await addOrgContext(db, 'org-a', { label: 'x', extractedText: 'y'.repeat(10) })
    expect(result.ok).toBe(true)
    expect(inserts).toHaveLength(1)
  })

  // A size check that could not run must not fall through to the insert, or
  // the cap silently stops applying whenever that read errors.
  it('fails closed when the size check itself errors', async () => {
    const { db, inserts } = fakeDb({ error: { message: 'read failed' } })
    const result = await addOrgContext(db, 'org-a', { label: 'x', extractedText: 'y' })
    expect(result.ok).toBe(false)
    expect(inserts).toHaveLength(0)
  })
})

describe('removeOrgContext', () => {
  it('scopes the delete by org as well as by id', async () => {
    const { db, eqs } = fakeDb({ data: [{ id: 'doc-1' }] })
    await removeOrgContext(db, 'org-a', 'doc-1')
    expect(eqs).toContainEqual(['org_id', 'org-a'])
    expect(eqs).toContainEqual(['id', 'doc-1'])
  })

  // A DELETE matching no row returns success with zero rows rather than
  // erroring, so reporting success without checking would tell a founder a
  // document was removed while it is still there.
  it('reports not-found when the delete matched nothing', async () => {
    const { db } = fakeDb({ data: [] })
    expect(await removeOrgContext(db, 'org-a', 'doc-1')).toEqual({
      ok: false,
      error: 'No such document.',
    })
  })

  it('reports success when a row was actually deleted', async () => {
    const { db } = fakeDb({ data: [{ id: 'doc-1' }] })
    expect(await removeOrgContext(db, 'org-a', 'doc-1')).toEqual({ ok: true })
  })
})
