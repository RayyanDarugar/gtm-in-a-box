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

// The full list `to-row.ts`'s `freeText` sweep is built from. Enumerated
// rather than trusting the array to stay complete — this is exactly the list
// a future edit could silently shrink.
const FREE_TEXT_FIELDS = [
  'one_sentence',
  'what_we_tried',
  'use_when',
  'do_not_use_when',
  'desired_outcome',
  'progress_signals',
  'inputs_required',
  'outputs_produced',
  'what_worked',
  'what_did_not_work',
  'evidence',
  'customization',
  'open_questions',
  'assets_raw',
] as const satisfies readonly (keyof Candidate)[]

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

  // Covers every field the freeText sweep is supposed to watch, not just one
  // of the fourteen — dropping any other field from that array is a silent
  // quarantine hole this loop is built to catch. confidence is pinned to a
  // real value so confidenceMissing/confidence.needsReview stay false and
  // the assertion can only pass because of the freeText marker itself.
  it.each(FREE_TEXT_FIELDS)('marks a candidate with a marker in %s as needs_review', (field) => {
    const out = candidateToRow(
      candidate({
        confidence: 'Repeated successfully',
        [field]: '[NEED FROM YOU] filler',
      } as Partial<Candidate>),
      ...ARGS,
    )
    expect(out.row.status).toBe('needs_review')
  })

  // The hole this closes: normalizeConfidence(null) returns needsReview false,
  // so a candidate with merely absent confidence would otherwise publish.
  it('marks a candidate with no confidence at all as needs_review', () => {
    const out = candidateToRow(candidate({ confidence: null }), ...ARGS)
    expect(out.row.status).toBe('needs_review')
  })

  // Guards the marker check from regressing into a marker-*only* check: a
  // confidence that is neither "[NEED FROM YOU]..." nor one of the four known
  // values must still quarantine, or normalizeConfidence's fallback branch
  // could stop being exercised without any test noticing.
  it('marks a candidate with an unrecognized, non-marker confidence as needs_review', () => {
    const out = candidateToRow(candidate({ confidence: 'pretty sure it works' }), ...ARGS)
    expect(out.row.status).toBe('needs_review')
  })

  // An ingested row is never born published, even when it looks complete and
  // carries a plausible confidence — that is exactly the case a human most
  // needs to check, since the model is likeliest to fill confidence when the
  // document states a result count. The enum still has to round-trip through
  // normalizeConfidence so it prefills the review form correctly; only the
  // status is unconditional.
  it('quarantines a candidate that is complete and has a real confidence, but still normalizes it', () => {
    const out = candidateToRow(candidate({ confidence: 'Repeated successfully' }), ...ARGS)
    expect(out.row.status).toBe('needs_review')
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
