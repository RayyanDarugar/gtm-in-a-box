import { describe, expect, it } from 'vitest'
import { candidateSchema, candidatesJsonSchema } from '@/lib/ingest/schema'

const valid = {
  summary: 'Stack-first prospecting beat keyword search',
  jtbd_slug: 'find-your-first-customers',
  one_sentence: 'We used TheirStack to find accounts already running Segment.',
  what_we_tried: 'Pulled 200 accounts by installed tech, then wrote to the ops lead.',
  use_when: null,
  do_not_use_when: null,
  desired_outcome: null,
  progress_signals: null,
  inputs_required: null,
  outputs_produced: null,
  what_worked: 'Reply rate roughly tripled.',
  what_did_not_work: null,
  evidence: '[NEED FROM YOU] the actual reply rate numbers',
  confidence: '[NEED FROM YOU] whether you have repeated this',
  customization: null,
  open_questions: null,
  assets_raw: null,
  motions: ['outbound'],
}

describe('candidateSchema', () => {
  it('accepts a well-formed candidate', () => {
    expect(candidateSchema.parse(valid)).toEqual(valid)
  })

  it('requires one_sentence — a candidate without it is not a playbook', () => {
    expect(() => candidateSchema.parse({ ...valid, one_sentence: '' })).toThrow()
  })

  it('requires what_we_tried', () => {
    expect(() => candidateSchema.parse({ ...valid, what_we_tried: '' })).toThrow()
  })

  it('requires a jtbd_slug', () => {
    expect(() => candidateSchema.parse({ ...valid, jtbd_slug: '' })).toThrow()
  })

  it('requires a summary for the selection card', () => {
    expect(() => candidateSchema.parse({ ...valid, summary: '' })).toThrow()
  })

  // Confidence is raw text on purpose so it can carry a marker, which is what
  // makes normalizeConfidence quarantine the row. Typing it as the enum here
  // would make that impossible.
  it('carries confidence as free text, not the enum', () => {
    expect(() => candidateSchema.parse({ ...valid, confidence: 'not an enum value' })).not.toThrow()
  })

  it('allows every optional field to be null', () => {
    const bare = { ...valid, what_worked: null, evidence: null, confidence: null }
    expect(() => candidateSchema.parse(bare)).not.toThrow()
  })
})

describe('candidatesJsonSchema', () => {
  it('sets additionalProperties false on every nested object', () => {
    const seen: boolean[] = []
    const walk = (node: unknown): void => {
      if (typeof node !== 'object' || node === null) return
      const obj = node as Record<string, unknown>
      if (obj.type === 'object') seen.push(obj.additionalProperties === false)
      for (const value of Object.values(obj)) walk(value)
    }
    walk(candidatesJsonSchema)
    expect(seen.length).toBeGreaterThan(1)
    expect(seen.every(Boolean)).toBe(true)
  })

  it('carries no minItems or minLength anywhere — structured outputs reject them', () => {
    const json = JSON.stringify(candidatesJsonSchema)
    expect(json).not.toContain('minItems')
    expect(json).not.toContain('minLength')
  })
})
