import { describe, expect, it } from 'vitest'
import { buildPlaybookRow, hashesToDelete } from '@/lib/import/playbooks'
import type { RawPlaybook } from '@/lib/import/read-xlsx'

const JTBD_BY_SLUG = new Map<string, string>([
  ['outbound-list-building-and-account-research', 'jtbd-outbound-id'],
  ['uncategorized', 'jtbd-uncat-id'],
])

function raw(overrides: Partial<RawPlaybook> = {}): RawPlaybook {
  return {
    name: 'Manav Johar ',
    company_id: 'superset',
    jtbd: 'Outbound: list building and account research',
    motion: 'Outbound-Sales-led, Founder-Sales-Led',
    one_sentence: 'Build hyper-targeted lists of stealth founders.',
    what_we_tried: 'Long story here.',
    use_when: 'Early-stage, keyword-defined targets.',
    do_not_use_when: 'Do not rely on Hawser alone for keyword precision.',
    desired_outcome: 'Qualified pipeline.',
    progress_signals: 'Reply rate.',
    inputs_required: 'Harmonic and Hawser access.',
    outputs_produced: 'Enriched list.',
    what_worked: 'Harmonic first.',
    what_did_not_work: 'Over-constraining the query.',
    evidence: 'List sizes.',
    confidence: 'Validated Once',
    assets: 'https://app.gohawser.ai/signin',
    customization: 'Swap the ICP.',
    owner_reviewed: 'Manav, July 30',
    open_questions: 'Can we merge lists?',
    ...overrides,
  }
}

describe('buildPlaybookRow', () => {
  it('resolves the JTBD slug to an id', () => {
    const prepared = buildPlaybookRow(raw(), JTBD_BY_SLUG)
    expect(prepared.row.jtbd_id).toBe('jtbd-outbound-id')
  })

  it('routes a literal Other category to the uncategorized bucket', () => {
    const prepared = buildPlaybookRow(raw({ jtbd: 'Other' }), JTBD_BY_SLUG)
    expect(prepared.row.jtbd_id).toBe('jtbd-uncat-id')
  })

  it('normalizes confidence and marks the row published', () => {
    const prepared = buildPlaybookRow(raw(), JTBD_BY_SLUG)
    expect(prepared.row.confidence).toBe('validated_once')
    expect(prepared.row.status).toBe('published')
  })

  it('quarantines a row containing a placeholder', () => {
    const prepared = buildPlaybookRow(
      raw({ confidence: '[NEED FROM RAYYAN] Marked Unproven pending evidence.' }),
      JTBD_BY_SLUG,
    )
    expect(prepared.row.status).toBe('needs_review')
    expect(prepared.row.confidence).toBeNull()
  })

  it('splits multi-value motions and preserves the raw string', () => {
    const prepared = buildPlaybookRow(raw(), JTBD_BY_SLUG)
    expect(prepared.motions).toEqual(['outbound-sales-led', 'founder-sales-led'])
    expect(prepared.row.motion_raw).toBe('Outbound-Sales-led, Founder-Sales-Led')
  })

  it('extracts assets', () => {
    const prepared = buildPlaybookRow(raw(), JTBD_BY_SLUG)
    expect(prepared.assets[0].url).toBe('https://app.gohawser.ai/signin')
  })

  it('normalizes the contributor name for dedup', () => {
    expect(buildPlaybookRow(raw(), JTBD_BY_SLUG).contributorName).toBe('manav johar')
  })

  it('produces a stable source_hash for identical input', () => {
    const a = buildPlaybookRow(raw(), JTBD_BY_SLUG)
    const b = buildPlaybookRow(raw(), JTBD_BY_SLUG)
    expect(a.row.source_hash).toBe(b.row.source_hash)
  })

  it('changes source_hash when any field changes', () => {
    const a = buildPlaybookRow(raw(), JTBD_BY_SLUG)
    const b = buildPlaybookRow(raw({ evidence: 'different' }), JTBD_BY_SLUG)
    expect(a.row.source_hash).not.toBe(b.row.source_hash)
  })

  it('always marks the source as sheet', () => {
    expect(buildPlaybookRow(raw(), JTBD_BY_SLUG).row.source).toBe('sheet')
  })
})

describe('hashesToDelete', () => {
  it('deletes nothing when the incoming set matches the existing set', () => {
    expect(hashesToDelete(['a', 'b'], ['b', 'a'])).toEqual([])
  })

  it('flags the stale hash left behind when a row is edited', () => {
    // "b" was edited and re-imported as "c"; "b" is now orphaned.
    expect(hashesToDelete(['a', 'b'], ['a', 'c'])).toEqual(['b'])
  })

  it('flags every existing hash when the incoming set is empty', () => {
    expect(hashesToDelete(['a', 'b'], [])).toEqual(['a', 'b'])
  })

  it('flags nothing when there was nothing existing', () => {
    expect(hashesToDelete([], ['a', 'b'])).toEqual([])
  })
})
