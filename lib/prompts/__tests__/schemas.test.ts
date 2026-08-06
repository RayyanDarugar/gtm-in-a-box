import { describe, expect, it } from 'vitest'
import { briefJsonSchema, briefSchema, parseCachedBrief } from '@/lib/prompts/schemas'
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
    situation: 'You are pre-launch with no pipeline and a stack-defined segment.',
    first_moves: [
      { move: 'Pick two lookalike accounts', playbook_id: 'pb-1' },
      { move: 'Write the ICP as an exclusion list', playbook_id: '' },
    ],
    hive_learnings: [{ point: 'TheirStack beat keyword search', playbook_id: 'pb-1' }],
    avoid: [{ point: 'Hawser drops hard keywords', playbook_id: 'pb-2' }],
    who_to_talk_to: [{ contributor: 'Thomas Zang', why: 'Ran this at Checksum' }],
  }

  it('accepts a well-formed brief', () => {
    expect(briefSchema.parse(valid)).toEqual(valid)
  })

  it('accepts an uncited avoid point — general practice needs no playbook', () => {
    const general = { ...valid, avoid: [{ point: 'No paid before organic pull', playbook_id: '' }] }
    expect(() => briefSchema.parse(general)).not.toThrow()
  })

  it('accepts an uncited first move', () => {
    const general = { ...valid, first_moves: [{ move: 'Instrument activation', playbook_id: '' }] }
    expect(() => briefSchema.parse(general)).not.toThrow()
  })

  // Permissive on purpose. Enforcing a citation here would turn one bad
  // bullet into a 502 for the whole brief; sanitizeBriefCitations drops it
  // instead. See spec section 3.2.
  it('does not reject an uncited hive learning at parse time', () => {
    const bad = { ...valid, hive_learnings: [{ point: 'unsourced', playbook_id: '' }] }
    expect(() => briefSchema.parse(bad)).not.toThrow()
  })

  it('still requires the playbook_id key to be present', () => {
    const bad = { ...valid, hive_learnings: [{ point: 'no key at all' }] }
    expect(() => briefSchema.parse(bad)).toThrow()
  })

  it('requires at least one first move', () => {
    expect(() => briefSchema.parse({ ...valid, first_moves: [] })).toThrow()
  })

  it('requires a non-empty situation', () => {
    expect(() => briefSchema.parse({ ...valid, situation: '' })).toThrow()
  })

  it('allows empty learnings and avoid for a zero-coverage job', () => {
    expect(() => briefSchema.parse({ ...valid, hive_learnings: [], avoid: [] })).not.toThrow()
  })
})

describe('parseCachedBrief', () => {
  const valid = {
    situation: 'You are pre-launch with no pipeline and a stack-defined segment.',
    first_moves: [{ move: 'Pick two lookalike accounts', playbook_id: 'pb-1' }],
    hive_learnings: [{ point: 'TheirStack beat keyword search', playbook_id: 'pb-1' }],
    avoid: [{ point: 'Hawser drops hard keywords', playbook_id: 'pb-2' }],
    who_to_talk_to: [{ contributor: 'Thomas Zang', why: 'Ran this at Checksum' }],
  }

  it('returns the parsed brief when cached content matches the current schema', () => {
    expect(parseCachedBrief(valid)).toEqual(valid)
  })

  it('returns null when cached content is missing a required field — a shape an older prompt version could have written', () => {
    const { who_to_talk_to: _drop, ...withoutWhoToTalkTo } = valid
    expect(parseCachedBrief(withoutWhoToTalkTo)).toBeNull()
  })

  it('returns null when cached content is not an object at all', () => {
    expect(parseCachedBrief(null)).toBeNull()
    expect(parseCachedBrief('a string, not a brief')).toBeNull()
    expect(parseCachedBrief(undefined)).toBeNull()
  })

  it('returns null when a list field holds the wrong item shape', () => {
    const malformed = { ...valid, first_moves: [{ move: 'no playbook_id key' }] }
    expect(parseCachedBrief(malformed)).toBeNull()
  })
})

describe('briefJsonSchema', () => {
  it('sets additionalProperties false, as structured outputs require', () => {
    expect(briefJsonSchema.additionalProperties).toBe(false)
  })

  it('declares every top-level field as required', () => {
    expect(briefJsonSchema.required).toEqual([
      'situation',
      'first_moves',
      'hive_learnings',
      'avoid',
      'who_to_talk_to',
    ])
  })

  it('carries no minItems or minLength anywhere — structured outputs reject them', () => {
    const json = JSON.stringify(briefJsonSchema)
    expect(json).not.toContain('minItems')
    expect(json).not.toContain('minLength')
  })

  it('sets additionalProperties false on every nested object', () => {
    const seen: boolean[] = []
    const walk = (node: unknown): void => {
      if (typeof node !== 'object' || node === null) return
      const obj = node as Record<string, unknown>
      if (obj.type === 'object') seen.push(obj.additionalProperties === false)
      for (const value of Object.values(obj)) walk(value)
    }
    walk(briefJsonSchema)
    expect(seen.length).toBeGreaterThan(1)
    expect(seen.every(Boolean)).toBe(true)
  })
})
