import { describe, expect, it } from 'vitest'
import { parsePlaybookForm, preparePlaybook } from '@/lib/contribute/playbook-form'

function fd(entries: [string, string][]): FormData {
  const f = new FormData()
  for (const [k, v] of entries) f.append(k, v)
  return f
}

const MINIMAL: [string, string][] = [
  ['jtbd_id', 'j1'],
  ['one_sentence', 'Build a list from tech-stack signals.'],
  ['what_we_tried', 'TheirStack search, then Apollo qualification.'],
]

describe('parsePlaybookForm', () => {
  it('accepts the minimum viable contribution', () => {
    const r = parsePlaybookForm(fd(MINIMAL))
    expect(r.ok).toBe(true)
  })

  it('rejects a missing one_sentence — it is the card title', () => {
    const r = parsePlaybookForm(fd([['jtbd_id', 'j1'], ['what_we_tried', 'x']]))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.one_sentence).toBeTruthy()
  })

  it('rejects a missing what_we_tried — a playbook with no story is not a playbook', () => {
    const r = parsePlaybookForm(fd([['jtbd_id', 'j1'], ['one_sentence', 'x']]))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.what_we_tried).toBeTruthy()
  })

  it('rejects a missing jtbd_id', () => {
    const r = parsePlaybookForm(fd([['one_sentence', 'x'], ['what_we_tried', 'y']]))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.jtbd_id).toBeTruthy()
  })

  it('treats blank optional fields as null rather than empty strings', () => {
    const r = parsePlaybookForm(fd([...MINIMAL, ['evidence', '   ']]))
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.evidence).toBeNull()
  })

  it('collects multi-select motions', () => {
    const r = parsePlaybookForm(
      fd([...MINIMAL, ['motions', 'outbound-sales-led'], ['motions', 'plg-self-serve']]),
    )
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.motions).toEqual(['outbound-sales-led', 'plg-self-serve'])
  })

  it('drops a motion slug that is not in the taxonomy', () => {
    const r = parsePlaybookForm(fd([...MINIMAL, ['motions', 'not-a-motion']]))
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.motions).toEqual([])
  })

  it('rejects a confidence value outside the enum', () => {
    const r = parsePlaybookForm(fd([...MINIMAL, ['confidence', 'very-sure']]))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.confidence).toBeTruthy()
  })

  it('accepts every real confidence value', () => {
    for (const c of ['unproven', 'directional', 'validated_once', 'repeated_successfully']) {
      const r = parsePlaybookForm(fd([...MINIMAL, ['confidence', c]]))
      expect(r.ok).toBe(true)
    }
  })
})

describe('preparePlaybook', () => {
  const input = parsePlaybookForm(
    fd([
      ...MINIMAL,
      ['confidence', 'directional'],
      ['motions', 'outbound-sales-led'],
      ['assets', 'https://app.gohawser.ai/signin and some notes'],
      ['do_not_use_when', 'High volume — build agentic infra instead.'],
    ]),
  )

  it('marks the row as an in-app contribution, never a sheet row', () => {
    if (!input.ok) throw new Error('fixture failed to parse')
    const p = preparePlaybook(input.value, 'j1', 'c1', 'kana', 'user-123')
    expect(p.row.source).toBe('in_app')
    expect(p.row.source_hash).toBeNull()
  })

  it('publishes immediately — contributions are not quarantined', () => {
    if (!input.ok) throw new Error('fixture failed to parse')
    expect(preparePlaybook(input.value, 'j1', 'c1', 'kana', 'user-123').row.status).toBe('published')
  })

  it('extracts asset urls using the importer normalizer', () => {
    if (!input.ok) throw new Error('fixture failed to parse')
    const p = preparePlaybook(input.value, 'j1', 'c1', 'kana', 'user-123')
    expect(p.assets.some((a) => a.url === 'https://app.gohawser.ai/signin')).toBe(true)
  })

  it('carries the motions through', () => {
    if (!input.ok) throw new Error('fixture failed to parse')
    expect(preparePlaybook(input.value, 'j1', 'c1', 'kana', 'user-123').motions).toEqual([
      'outbound-sales-led',
    ])
  })

  it('preserves do_not_use_when — it is the field that stops bad recommendations', () => {
    if (!input.ok) throw new Error('fixture failed to parse')
    const p = preparePlaybook(input.value, 'j1', 'c1', 'kana', 'user-123')
    expect(p.row.do_not_use_when).toContain('agentic infra')
  })

  it('tolerates a null company slug', () => {
    if (!input.ok) throw new Error('fixture failed to parse')
    expect(preparePlaybook(input.value, 'j1', 'c1', null, 'user-123').row.company_slug).toBeNull()
  })

  it('sets created_by to the authenticated user', () => {
    if (!input.ok) throw new Error('fixture failed to parse')
    const p = preparePlaybook(input.value, 'j1', 'c1', 'kana', 'user-123')
    expect(p.row.created_by).toBe('user-123')
  })
})
