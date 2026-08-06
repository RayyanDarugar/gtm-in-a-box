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

// candidateToRow no longer sweeps these fields for a placeholder marker —
// status is unconditional, see the comment on candidateToRow. This is the
// full set of free-text fields a candidate carries, kept here so the tests
// below can exercise candidateToRow across every shape the extractor
// produces. The equivalent sweep is still live, and still marker-driven, at
// app/(app)/contribute/actions.ts:224-239. That file has no test file and
// cannot have one under this project's config, so that sweep's field list is
// untested — a known gap, not addressed by this file.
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
  // Status is unconditional now (see the comment on candidateToRow), so a
  // marker no longer has to be present for this to pass — a row with a
  // marker still cannot reach a prompt until a human clears it, but that is
  // true of every ingested row, marker or not. Kept as documentation of one
  // real extractor shape.
  it('marks a candidate with a marker as needs_review', () => {
    const out = candidateToRow(
      candidate({ confidence: '[NEED FROM YOU] how many times' }),
      ...ARGS,
    )
    expect(out.row.status).toBe('needs_review')
  })

  // Status is unconditional now, so this passes for any input, marker or
  // not — that is the correct consequence of the fix, not evidence of marker
  // coverage. Kept, with confidence pinned to a real value, because it still
  // documents that a candidate with a marker in any of the fourteen
  // free-text fields is a shape candidateToRow actually receives and still
  // quarantines (trivially, along with everything else). It does not
  // exercise a marker-detection code path — that path no longer exists here;
  // see the comment on FREE_TEXT_FIELDS above for where it moved.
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

  // Status is unconditional now, so this passes regardless of confidence.
  // Kept because it still documents a real extractor shape (confidence
  // absent entirely) and keeps normalizeConfidence(null) — needsReview:
  // false, value: null — exercised and under test, even though that
  // needsReview value no longer feeds the status decision here.
  it('marks a candidate with no confidence at all as needs_review', () => {
    const out = candidateToRow(candidate({ confidence: null }), ...ARGS)
    expect(out.row.status).toBe('needs_review')
  })

  // Status is unconditional now, so this passes regardless of confidence.
  // Kept because it still documents a real extractor shape (a confidence
  // string that is neither a "[NEED FROM YOU]..." marker nor one of the four
  // known values) and keeps normalizeConfidence's fallback branch — for
  // unrecognized text — exercised and under test.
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
