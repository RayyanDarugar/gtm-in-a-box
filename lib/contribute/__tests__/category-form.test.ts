import { describe, expect, it } from 'vitest'
import {
  parseCategoryForm,
  prepareProposal,
  STAGE_GROUP_OPTIONS,
} from '@/lib/contribute/category-form'

function fd(entries: [string, string][]): FormData {
  const f = new FormData()
  for (const [k, v] of entries) f.append(k, v)
  return f
}

const OK: [string, string][] = [
  ['title', 'Pricing and packaging'],
  ['so_that', 'Decide what to charge before you have customers'],
  ['stage_group', 'Foundation'],
]

describe('STAGE_GROUP_OPTIONS', () => {
  it('offers exactly the eight bands the library groups by', () => {
    expect(STAGE_GROUP_OPTIONS).toEqual([
      'Foundation',
      'Discovery',
      'Presence',
      'Demand',
      'Pipeline',
      'Partnerships',
      'Operations',
      'Measurement',
    ])
  })
})

describe('parseCategoryForm', () => {
  it('accepts a well-formed proposal', () => {
    expect(parseCategoryForm(fd(OK)).ok).toBe(true)
  })

  it('requires a title', () => {
    const r = parseCategoryForm(fd([['so_that', 'x'], ['stage_group', 'Foundation']]))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.title).toBeTruthy()
  })

  it('requires a so_that — the plain-language reason the job exists', () => {
    const r = parseCategoryForm(fd([['title', 'x'], ['stage_group', 'Foundation']]))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.so_that).toBeTruthy()
  })

  it('rejects a stage group that is not one of the eight', () => {
    const r = parseCategoryForm(fd([...OK.slice(0, 2), ['stage_group', 'Vibes']]))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.stage_group).toBeTruthy()
  })
})

describe('prepareProposal', () => {
  it('slugs the title', () => {
    const r = parseCategoryForm(fd(OK))
    if (!r.ok) throw new Error('fixture failed')
    expect(prepareProposal(r.value, 'u1').slug).toBe('pricing-and-packaging')
  })

  it('always lands as proposed, never published', () => {
    const r = parseCategoryForm(fd(OK))
    if (!r.ok) throw new Error('fixture failed')
    expect(prepareProposal(r.value, 'u1').status).toBe('proposed')
  })

  it('records who proposed it', () => {
    const r = parseCategoryForm(fd(OK))
    if (!r.ok) throw new Error('fixture failed')
    expect(prepareProposal(r.value, 'u1').proposed_by).toBe('u1')
  })

  it('sorts proposals after every real category', () => {
    const r = parseCategoryForm(fd(OK))
    if (!r.ok) throw new Error('fixture failed')
    expect(prepareProposal(r.value, 'u1').sort_order).toBeGreaterThan(900)
  })

  // guide_md is the PUBLIC guide: rendered on the library card and injected
  // into every generated brief. The rationale is written for the owner's eyes
  // during review, so approving must never turn it into published guidance.
  it('keeps the rationale out of the public guide field', () => {
    const r = parseCategoryForm(fd([...OK, ['rationale', 'we got burned on this before']]))
    if (!r.ok) throw new Error('fixture failed')
    const proposal = prepareProposal(r.value, 'u1')
    expect(proposal.proposal_rationale).toBe('we got burned on this before')
    expect(proposal).not.toHaveProperty('guide_md')
  })
})
