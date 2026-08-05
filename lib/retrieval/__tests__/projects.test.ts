import { describe, expect, it } from 'vitest'
import { nextSortOrder } from '@/lib/retrieval/projects'

describe('nextSortOrder', () => {
  it('starts at 0 for an empty board', () => {
    expect(nextSortOrder([])).toBe(0)
  })

  it('returns one past the highest, not the count', () => {
    expect(nextSortOrder([{ sort_order: 0 }, { sort_order: 7 }])).toBe(8)
  })

  // Deleting a middle task must not cause the next insert to collide.
  it('is unaffected by gaps', () => {
    expect(nextSortOrder([{ sort_order: 0 }, { sort_order: 99 }])).toBe(100)
  })

  it('tolerates a negative sort_order without going backwards', () => {
    expect(nextSortOrder([{ sort_order: -5 }])).toBe(0)
  })
})
