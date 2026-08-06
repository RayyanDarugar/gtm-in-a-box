import { describe, expect, it } from 'vitest'
import { candidateToRow } from '@/lib/ingest/to-row'
import type { Candidate } from '@/lib/ingest/schema'

function candidate(over: Partial<Candidate> = {}): Candidate {
  return {
    summary: 'Stack-first prospecting',
    jtbd_slug: 'find-first-customers',
    one_sentence: 'We used TheirStack to find accounts running Segment.',
    what_we_tried: 'Pulled 200 accounts, wrote to the ops lead.',
    use_when: null,
    do_not_use_when: null,
    desired_outcome: null,
    progress_signals: null,
    inputs_required: null,
    outputs_produced: null,
    what_worked: null,
    what_did_not_work: null,
    evidence: null,
    confidence: null,
    customization: null,
    open_questions: null,
    assets_raw: null,
    motions: [],
    ...over,
  }
}

const ARGS = ['jtbd-uuid', 'contributor-uuid', null, 'user-uuid'] as const

describe('candidateToRow', () => {
  // The whole quarantine turns on this: a marker anywhere means the row cannot
  // reach a prompt until a human clears it.
  it('marks a candidate with a marker as needs_review', () => {
    const out = candidateToRow(
      candidate({ confidence: '[NEED FROM YOU] how many times' }),
      ...ARGS,
    )
    expect(out.row.status).toBe('needs_review')
  })

  it('marks a candidate with a marker in any other field as needs_review', () => {
    const out = candidateToRow(candidate({ evidence: '[NEED FROM YOU] the numbers' }), ...ARGS)
    expect(out.row.status).toBe('needs_review')
  })

  // The hole this closes: normalizeConfidence(null) returns needsReview false,
  // so a candidate with merely absent confidence would otherwise publish.
  it('marks a candidate with no confidence at all as needs_review', () => {
    const out = candidateToRow(candidate({ confidence: null }), ...ARGS)
    expect(out.row.status).toBe('needs_review')
  })

  it('publishes a candidate that is complete and has a real confidence', () => {
    const out = candidateToRow(candidate({ confidence: 'Repeated successfully' }), ...ARGS)
    expect(out.row.status).toBe('published')
    expect(out.row.confidence).toBe('repeated_successfully')
  })

  it('normalizes a marker confidence to null rather than storing the marker', () => {
    const out = candidateToRow(candidate({ confidence: '[NEED FROM YOU] how many' }), ...ARGS)
    expect(out.row.confidence).toBeNull()
  })

  it('carries the ids it was given', () => {
    const out = candidateToRow(candidate(), ...ARGS)
    expect(out.row.jtbd_id).toBe('jtbd-uuid')
    expect(out.row.contributor_id).toBe('contributor-uuid')
    expect(out.row.created_by).toBe('user-uuid')
    expect(out.row.source).toBe('in_app')
  })

  it('turns assets_raw into assets', () => {
    const out = candidateToRow(candidate({ assets_raw: 'https://example.com/doc' }), ...ARGS)
    expect(out.assets.length).toBeGreaterThan(0)
  })
})
