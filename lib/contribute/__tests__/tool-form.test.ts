import { describe, expect, it } from 'vitest'
import {
  NEW_TOOL_VALUE,
  mayUpsertToolReview,
  parseToolReviewForm,
  prepareNewTool,
  prepareToolReview,
} from '@/lib/contribute/tool-form'

function fd(entries: [string, string][]): FormData {
  const f = new FormData()
  for (const [k, v] of entries) f.append(k, v)
  return f
}

const EXISTING: [string, string][] = [
  ['tool_id', 'tool-1'],
  ['rating', '4.5'],
]

const NEW: [string, string][] = [
  ['tool_id', NEW_TOOL_VALUE],
  ['rating', '5'],
  ['new_tool_name', 'Hawser'],
  ['new_tool_link', 'gohawser.ai'],
  ['new_tool_category', 'CRM & sales engagement'],
]

describe('parseToolReviewForm', () => {
  it('accepts a review of an existing tool with just a rating', () => {
    const r = parseToolReviewForm(fd(EXISTING))
    expect(r.ok).toBe(true)
  })

  it('rejects a missing tool_id', () => {
    const r = parseToolReviewForm(fd([['rating', '4']]))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.tool_id).toBeTruthy()
  })

  it('rejects a missing rating', () => {
    const r = parseToolReviewForm(fd([['tool_id', 'tool-1']]))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.rating).toBeTruthy()
  })

  it('rejects a rating off the half-star grid', () => {
    const r = parseToolReviewForm(fd([['tool_id', 'tool-1'], ['rating', '4.3']]))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.rating).toBeTruthy()
  })

  it('rejects a rating below the floor', () => {
    const r = parseToolReviewForm(fd([['tool_id', 'tool-1'], ['rating', '0']]))
    expect(r.ok).toBe(false)
  })

  it('rejects a rating above the ceiling', () => {
    const r = parseToolReviewForm(fd([['tool_id', 'tool-1'], ['rating', '5.5']]))
    expect(r.ok).toBe(false)
  })

  it('accepts every half-star step from 0.5 to 5', () => {
    for (let i = 1; i <= 10; i++) {
      const r = parseToolReviewForm(fd([['tool_id', 'tool-1'], ['rating', String(i / 2)]]))
      expect(r.ok).toBe(true)
    }
  })

  it('treats blank optional fields as null rather than empty strings', () => {
    const r = parseToolReviewForm(fd([...EXISTING, ['use_case', '   ']]))
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.use_case).toBeNull()
  })

  it('accepts a new tool with name, link, and category', () => {
    const r = parseToolReviewForm(fd(NEW))
    expect(r.ok).toBe(true)
  })

  it('rejects a new tool missing a name', () => {
    const r = parseToolReviewForm(fd(NEW.filter(([k]) => k !== 'new_tool_name')))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.new_tool_name).toBeTruthy()
  })

  it('rejects a new tool missing a link', () => {
    const r = parseToolReviewForm(fd(NEW.filter(([k]) => k !== 'new_tool_link')))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.new_tool_link).toBeTruthy()
  })

  it('rejects a new tool with a category outside the taxonomy', () => {
    const r = parseToolReviewForm(
      fd(NEW.map(([k, v]) => (k === 'new_tool_category' ? [k, 'Not a category'] : [k, v]) as [string, string])),
    )
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.new_tool_category).toBeTruthy()
  })

  it('does not require new-tool fields when reviewing an existing tool', () => {
    const r = parseToolReviewForm(fd(EXISTING))
    expect(r.ok).toBe(true)
  })
})

describe('prepareNewTool', () => {
  it('normalizes the name for dedup and the link into a full URL', () => {
    const parsed = parseToolReviewForm(fd(NEW))
    if (!parsed.ok) throw new Error('fixture failed to parse')
    const tool = prepareNewTool(parsed.value, 'user-123')
    expect(tool.normalized_name).toBe('hawser')
    expect(tool.link).toBe('https://gohawser.ai')
    expect(tool.created_by).toBe('user-123')
  })

  it('leaves an already-qualified link untouched', () => {
    const parsed = parseToolReviewForm(
      fd(NEW.map(([k, v]) => (k === 'new_tool_link' ? [k, 'https://gohawser.ai/pricing'] : [k, v]) as [string, string])),
    )
    if (!parsed.ok) throw new Error('fixture failed to parse')
    expect(prepareNewTool(parsed.value, 'user-123').link).toBe('https://gohawser.ai/pricing')
  })
})

describe('prepareToolReview', () => {
  it('carries the rating and free-text fields through, scoped to the resolved tool', () => {
    const parsed = parseToolReviewForm(fd([...EXISTING, ['good_for', 'Fast setup']]))
    if (!parsed.ok) throw new Error('fixture failed to parse')
    const review = prepareToolReview(parsed.value, 'tool-1', 'contrib-1', 'user-123')
    expect(review).toEqual({
      tool_id: 'tool-1',
      contributor_id: 'contrib-1',
      created_by: 'user-123',
      rating: 4.5,
      use_case: null,
      good_for: 'Fast setup',
      bad_for: null,
      tips_and_tricks: null,
    })
  })

  it('tolerates a null contributor id', () => {
    const parsed = parseToolReviewForm(fd(EXISTING))
    if (!parsed.ok) throw new Error('fixture failed to parse')
    expect(prepareToolReview(parsed.value, 'tool-1', null, 'user-123').contributor_id).toBeNull()
  })
})

describe('mayUpsertToolReview', () => {
  it('allows a fresh review with no existing row', () => {
    expect(mayUpsertToolReview(null, '')).toBe(true)
  })

  it('allows a fresh review even if a stray id was submitted', () => {
    expect(mayUpsertToolReview(null, 'review-9')).toBe(true)
  })

  it('allows an edit whose hidden id matches the existing review', () => {
    expect(mayUpsertToolReview('review-1', 'review-1')).toBe(true)
  })

  it('refuses when no id was submitted but a review already exists', () => {
    expect(mayUpsertToolReview('review-1', '')).toBe(false)
  })

  it('refuses when the submitted id points at a different review', () => {
    expect(mayUpsertToolReview('review-1', 'review-2')).toBe(false)
  })
})
