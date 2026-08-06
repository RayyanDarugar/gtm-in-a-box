import { describe, expect, it } from 'vitest'
import { sanitizeCandidates } from '@/lib/ingest/sanitize'
import type { Candidate } from '@/lib/ingest/schema'

const ALLOWED = ['find-first-customers', 'price-it']

function candidate(over: Partial<Candidate> = {}): Candidate {
  return {
    summary: 'Stack-first prospecting beat keyword search',
    jtbd_slug: 'find-first-customers',
    one_sentence: 'We used TheirStack to find accounts already running Segment.',
    what_we_tried: 'Pulled 200 accounts by installed tech, then wrote to the ops lead.',
    use_when: null,
    do_not_use_when: null,
    desired_outcome: null,
    progress_signals: null,
    inputs_required: null,
    outputs_produced: null,
    what_worked: null,
    what_did_not_work: null,
    evidence: null,
    confidence: '[NEED FROM YOU] how many times you have run this',
    customization: null,
    open_questions: null,
    assets_raw: null,
    motions: ['outbound-sales-led'],
    ...over,
  }
}

describe('sanitizeCandidates', () => {
  it('leaves a valid candidate untouched', () => {
    const input = [candidate()]
    expect(sanitizeCandidates(input, ALLOWED)).toEqual(input)
  })

  // Same guarantee sanitizeBriefCitations gives the brief path: a slug that was
  // never supplied was never in the model's context and cannot be a real choice.
  it('drops a candidate citing a slug that was never supplied', () => {
    expect(sanitizeCandidates([candidate({ jtbd_slug: 'invented-slug' })], ALLOWED)).toEqual([])
  })

  it('keeps valid candidates while dropping invalid ones from the same batch', () => {
    const good = candidate()
    const bad = candidate({ jtbd_slug: 'ghost', summary: 'invented' })
    expect(sanitizeCandidates([good, bad], ALLOWED)).toEqual([good])
  })

  it('drops a candidate whose required fields came back blank', () => {
    expect(sanitizeCandidates([candidate({ one_sentence: '   ' })], ALLOWED)).toEqual([])
    expect(sanitizeCandidates([candidate({ what_we_tried: '' })], ALLOWED)).toEqual([])
  })

  it('drops every candidate when the catalog is empty', () => {
    expect(sanitizeCandidates([candidate()], [])).toEqual([])
  })

  it('does not mutate its input', () => {
    const input = [candidate({ motions: ['outbound-sales-led', 'not-a-motion'] })]
    const before = JSON.stringify(input)
    sanitizeCandidates(input, ALLOWED)
    expect(JSON.stringify(input)).toBe(before)
  })

  it('strips motion slugs that are not real motions', () => {
    const out = sanitizeCandidates(
      [candidate({ motions: ['outbound-sales-led', 'not-a-motion'] })],
      ALLOWED,
    )
    expect(out[0].motions).not.toContain('not-a-motion')
  })
})
