import { describe, expect, it } from 'vitest'
import { briefJsonSchema, briefSchema } from '@/lib/prompts/schemas'
import { EFFORT, MAX_TOKENS, MODEL } from '@/lib/prompts/model'

describe('model config', () => {
  it('pins Sonnet 5', () => {
    expect(MODEL).toBe('claude-sonnet-5')
  })

  it('uses high effort on every path in this phase', () => {
    for (const value of Object.values(EFFORT)) expect(value).toBe('high')
  })

  it('gives the brief enough room for thinking plus output', () => {
    expect(MAX_TOKENS.brief).toBeGreaterThanOrEqual(8000)
  })
})

describe('briefSchema', () => {
  const valid = {
    what_it_is: 'Building a target account list.',
    why_now: 'You are pre-launch with no pipeline.',
    hive_learnings: [{ point: 'TheirStack beat keyword search', playbook_id: 'pb-1' }],
    avoid: [{ point: 'Hawser drops hard keywords', playbook_id: 'pb-2' }],
    first_steps: ['Pick two lookalike accounts', 'Pull their stack', 'Search on it'],
    who_to_talk_to: [{ contributor: 'Thomas Zang', why: 'Ran this at Checksum' }],
  }

  it('accepts a well-formed brief', () => {
    expect(briefSchema.parse(valid)).toEqual(valid)
  })

  it('rejects a learning without a playbook citation', () => {
    const bad = { ...valid, hive_learnings: [{ point: 'unsourced claim' }] }
    expect(() => briefSchema.parse(bad)).toThrow()
  })

  it('requires at least one first step', () => {
    expect(() => briefSchema.parse({ ...valid, first_steps: [] })).toThrow()
  })

  it('allows empty learnings for a zero-coverage job', () => {
    expect(() =>
      briefSchema.parse({ ...valid, hive_learnings: [], avoid: [] }),
    ).not.toThrow()
  })
})

describe('briefJsonSchema', () => {
  it('sets additionalProperties false, as structured outputs require', () => {
    expect(briefJsonSchema.additionalProperties).toBe(false)
  })

  it('declares every top-level field as required', () => {
    expect(briefJsonSchema.required).toEqual([
      'what_it_is',
      'why_now',
      'hive_learnings',
      'avoid',
      'first_steps',
      'who_to_talk_to',
    ])
  })
})
