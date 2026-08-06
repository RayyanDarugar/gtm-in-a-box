import { describe, expect, it } from 'vitest'
import {
  buildToolDirectory,
  groupToolCategoryCounts,
  mapToolRow,
} from '@/lib/retrieval/tools'
import type { ToolWithReviews } from '@/lib/types'

describe('groupToolCategoryCounts', () => {
  it('includes every canonical category, even at zero', () => {
    const out = groupToolCategoryCounts([{ category: 'CRM & sales engagement' }])
    expect(out).toHaveLength(9)
    expect(out.find((c) => c.category === 'Other')).toEqual({ category: 'Other', count: 0 })
  })

  it('counts tools per category', () => {
    const out = groupToolCategoryCounts([
      { category: 'CRM & sales engagement' },
      { category: 'CRM & sales engagement' },
      { category: 'Other' },
    ])
    expect(out.find((c) => c.category === 'CRM & sales engagement')?.count).toBe(2)
    expect(out.find((c) => c.category === 'Other')?.count).toBe(1)
  })

  it('orders categories canonically regardless of input order', () => {
    const out = groupToolCategoryCounts([
      { category: 'Other' },
      { category: 'CRM & sales engagement' },
    ])
    expect(out[0].category).toBe('CRM & sales engagement')
    expect(out[out.length - 1].category).toBe('Other')
  })

  it('keeps an unrecognised category, after the canonical ones', () => {
    const out = groupToolCategoryCounts([{ category: 'Something New' }])
    expect(out[out.length - 1]).toEqual({ category: 'Something New', count: 1 })
  })
})

function tool(over: Partial<ToolWithReviews> = {}): ToolWithReviews {
  return {
    id: 't1',
    name: 'Hawser',
    normalized_name: 'hawser',
    link: 'https://gohawser.ai',
    category: 'CRM & sales engagement',
    created_at: '2026-01-01T00:00:00Z',
    reviews: [],
    avgRating: null,
    reviewCount: 0,
    ...over,
  }
}

describe('buildToolDirectory', () => {
  it('groups tools under their category', () => {
    const out = buildToolDirectory([tool(), tool({ id: 't2', category: 'Other', name: 'Zapier' })])
    const crm = out.find((g) => g.category === 'CRM & sales engagement')
    const other = out.find((g) => g.category === 'Other')
    expect(crm?.tools.map((t) => t.name)).toEqual(['Hawser'])
    expect(other?.tools.map((t) => t.name)).toEqual(['Zapier'])
  })

  it('includes every category, empty ones included', () => {
    const out = buildToolDirectory([])
    expect(out).toHaveLength(9)
    expect(out.every((g) => g.tools.length === 0)).toBe(true)
  })

  it('ranks the best-reviewed tool first within a category', () => {
    const out = buildToolDirectory([
      tool({ id: 't1', name: 'Low', avgRating: 2 }),
      tool({ id: 't2', name: 'High', avgRating: 4.5 }),
    ])
    const crm = out.find((g) => g.category === 'CRM & sales engagement')
    expect(crm?.tools.map((t) => t.name)).toEqual(['High', 'Low'])
  })

  it('puts un-reviewed tools last, alphabetically among themselves', () => {
    const out = buildToolDirectory([
      tool({ id: 't1', name: 'Zeta', avgRating: null }),
      tool({ id: 't2', name: 'Alpha', avgRating: null }),
      tool({ id: 't3', name: 'Rated', avgRating: 3 }),
    ])
    const crm = out.find((g) => g.category === 'CRM & sales engagement')
    expect(crm?.tools.map((t) => t.name)).toEqual(['Rated', 'Alpha', 'Zeta'])
  })
})

describe('mapToolRow', () => {
  it('computes the average rating and review count from embedded reviews', () => {
    const out = mapToolRow({
      id: 't1',
      name: 'Hawser',
      normalized_name: 'hawser',
      link: 'https://gohawser.ai',
      category: 'CRM & sales engagement',
      created_at: '2026-01-01T00:00:00Z',
      tool_reviews: [
        {
          id: 'r1', tool_id: 't1', rating: '4.5', use_case: null, good_for: null,
          bad_for: null, tips_and_tricks: null, created_at: '2026-01-02T00:00:00Z',
          contributors: { id: 'c1', name: 'Thomas', normalized_name: 'thomas', email: 't@x.com', bio: null },
        },
        {
          id: 'r2', tool_id: 't1', rating: '3.5', use_case: null, good_for: null,
          bad_for: null, tips_and_tricks: null, created_at: '2026-01-01T00:00:00Z',
          contributors: null,
        },
      ],
    })
    expect(out.avgRating).toBe(4)
    expect(out.reviewCount).toBe(2)
  })

  it('sorts reviews newest first', () => {
    const out = mapToolRow({
      id: 't1', name: 'Hawser', normalized_name: 'hawser', link: null,
      category: 'Other', created_at: '2026-01-01T00:00:00Z',
      tool_reviews: [
        { id: 'old', tool_id: 't1', rating: '3', use_case: null, good_for: null, bad_for: null, tips_and_tricks: null, created_at: '2026-01-01T00:00:00Z', contributors: null },
        { id: 'new', tool_id: 't1', rating: '5', use_case: null, good_for: null, bad_for: null, tips_and_tricks: null, created_at: '2026-01-03T00:00:00Z', contributors: null },
      ],
    })
    expect(out.reviews.map((r) => r.id)).toEqual(['new', 'old'])
  })

  it('reports a null average and zero count for a tool with no reviews', () => {
    const out = mapToolRow({
      id: 't1', name: 'Hawser', normalized_name: 'hawser', link: null,
      category: 'Other', created_at: '2026-01-01T00:00:00Z', tool_reviews: [],
    })
    expect(out.avgRating).toBeNull()
    expect(out.reviewCount).toBe(0)
  })
})
