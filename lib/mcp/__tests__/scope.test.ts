import { describe, expect, it } from 'vitest'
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
function fakeDb(result: { data?: unknown; error?: { message: string } } = {}) {
  const eqs: [string, unknown][] = []
  const inserts: Record<string, unknown>[] = []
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
    then: (resolve: (v: unknown) => unknown) =>
      Promise.resolve(resolve({ data: result.data ?? [], error: result.error ?? null })),
  }
  return { eqs, inserts, db: { from: () => builder } as never }
}

describe('getMyDrafts', () => {
  it('filters to the calling founder — with RLS bypassed this is the whole guarantee', async () => {
    const { db, eqs } = fakeDb()
    await getMyDrafts(db, 'profile-a')
    expect(eqs).toContainEqual(['created_by', 'profile-a'])
  })

  it('filters to drafts, so published rows never arrive here', async () => {
    const { db, eqs } = fakeDb()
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
    const { db, eqs } = fakeDb()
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
    const { db, inserts } = fakeDb({ data: { id: 'doc-1' } })
    await addOrgContext(db, 'org-a', { label: 'Positioning', extractedText: 'text' })
    expect(inserts[0]).toMatchObject({ org_id: 'org-a' })
  })

  // kind is NOT NULL with a check constraint of ('upload', 'url'), so omitting
  // it fails at the database rather than in review.
  it('sets a kind that satisfies the check constraint', async () => {
    const { db, inserts } = fakeDb({ data: { id: 'doc-1' } })
    await addOrgContext(db, 'org-a', { label: 'Positioning', extractedText: 'text' })
    expect(['upload', 'url']).toContain(inserts[0].kind)
  })

  it('reports the error rather than throwing when the insert fails', async () => {
    const { db } = fakeDb({ data: null, error: { message: 'nope' } })
    const result = await addOrgContext(db, 'org-a', { label: 'x', extractedText: 'y' })
    expect(result).toEqual({ ok: false, error: 'nope' })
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
