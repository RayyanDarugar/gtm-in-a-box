import { describe, expect, it } from 'vitest'
import { computePlaybookStatus } from '@/lib/contribute/write'
import type { PlaybookFormInput } from '@/lib/contribute/playbook-form'

/**
 * The marker sweep that decides whether a draft publishes. It lived inside a
 * server action until the MCP extraction, which this project's vitest setup
 * cannot reach — so this is its first test coverage.
 */
function form(over: Partial<PlaybookFormInput> = {}): PlaybookFormInput {
  return {
    jtbd_id: '11111111-1111-1111-1111-111111111111',
    one_sentence: 'How we ran design partner interviews',
    what_we_tried: 'We ran six interviews over two weeks.',
    use_when: null,
    do_not_use_when: null,
    desired_outcome: null,
    progress_signals: null,
    inputs_required: null,
    outputs_produced: null,
    what_worked: null,
    what_did_not_work: null,
    evidence: null,
    confidence: 'validated_once',
    customization: null,
    open_questions: null,
    assets_raw: null,
    motions: [],
    ...over,
  }
}

describe('computePlaybookStatus', () => {
  it('publishes a clean submission with a real confidence', () => {
    expect(computePlaybookStatus(form()).status).toBe('published')
  })

  // The <select> submits the enum key ("validated_once") but
  // normalizeConfidence only recognizes the prose form ("validated once"), and
  // an unrecognized string comes back needsReview: true. So without the
  // underscore swap, picking a real confidence would silently block
  // publishing — this pins all four.
  it('recognises every enum-key confidence as a real pick', () => {
    const all = ['unproven', 'directional', 'validated_once', 'repeated_successfully'] as const
    for (const c of all) {
      const { status, normalized } = computePlaybookStatus(form({ confidence: c }))
      expect(normalized.confidence, `${c} should be recognised`).toBe(c)
      expect(status, `${c} should not block publishing`).toBe('published')
    }
  })

  it('keeps a draft unpublished when a marker sits in any free-text field', () => {
    expect(computePlaybookStatus(form({ what_worked: '[NEED FROM YOU] the numbers' })).status)
      .toBe('needs_review')
  })

  it('catches a bare [NEED] marker, not only the full phrasing', () => {
    expect(computePlaybookStatus(form({ evidence: '[NEED]' })).status).toBe('needs_review')
  })

  // assets_raw is the fourteenth field and the one most easily forgotten: the
  // draft page rejoins saved asset rows into that textarea, so a marker in an
  // asset label round-trips onto the form. Dropping it once let a draft
  // publish with a literal "[NEED …]" string as a rendered asset.
  it('blocks publishing on a marker in assets_raw', () => {
    expect(computePlaybookStatus(form({ assets_raw: '[NEED FROM YOU] the deck link' })).status)
      .toBe('needs_review')
  })

  it('blocks publishing on a marker in the title', () => {
    expect(computePlaybookStatus(form({ one_sentence: '[NEED FROM YOU] a title' })).status)
      .toBe('needs_review')
  })

  // A founder leaving the dropdown on "Not sure yet" is a legible, deliberate
  // state — unlike ingestion, a blank confidence is not itself disqualifying.
  it('still publishes when confidence is blank but nothing is marked', () => {
    expect(computePlaybookStatus(form({ confidence: null })).status).toBe('published')
  })

  it('returns the input unchanged apart from the normalized confidence', () => {
    const input = form({ what_we_tried: 'Six interviews.' })
    const { normalized } = computePlaybookStatus(input)
    expect(normalized.what_we_tried).toBe('Six interviews.')
    expect(normalized.jtbd_id).toBe(input.jtbd_id)
  })

  it('does not mutate the input it was given', () => {
    const input = form()
    const before = JSON.stringify(input)
    computePlaybookStatus(input)
    expect(JSON.stringify(input)).toBe(before)
  })
})
