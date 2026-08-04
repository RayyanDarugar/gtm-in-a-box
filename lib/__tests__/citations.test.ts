import { describe, expect, it } from 'vitest'
import { parseCitations } from '@/lib/citations'

const VALID = ['aaaaaaaa-1111-2222-3333-444444444444', 'bbbbbbbb-1111-2222-3333-444444444444']

describe('parseCitations', () => {
  it('splits text around a citation marker', () => {
    const { segments } = parseCitations(`Do this.[[pb:${VALID[0]}]] Then that.`, VALID)
    expect(segments).toEqual([
      { kind: 'text', text: 'Do this.' },
      { kind: 'cite', playbookId: VALID[0] },
      { kind: 'text', text: ' Then that.' },
    ])
  })

  it('handles plain text with no citations', () => {
    const { segments } = parseCitations('Just prose.', VALID)
    expect(segments).toEqual([{ kind: 'text', text: 'Just prose.' }])
  })

  it('handles several citations in one string', () => {
    const { segments } = parseCitations(`A[[pb:${VALID[0]}]]B[[pb:${VALID[1]}]]`, VALID)
    expect(segments.filter((s) => s.kind === 'cite')).toHaveLength(2)
  })

  it('drops a hallucinated id and reports it', () => {
    const bogus = 'cccccccc-9999-9999-9999-999999999999'
    const { segments, invalidIds } = parseCitations(`Claim.[[pb:${bogus}]]`, VALID)
    expect(segments.some((s) => s.kind === 'cite')).toBe(false)
    expect(invalidIds).toEqual([bogus])
  })

  it('does not leave the raw marker in the rendered text when an id is invalid', () => {
    const bogus = 'cccccccc-9999-9999-9999-999999999999'
    const { segments } = parseCitations(`Claim.[[pb:${bogus}]] More.`, VALID)
    const rendered = segments.map((s) => (s.kind === 'text' ? s.text : '')).join('')
    expect(rendered).not.toContain('[[pb:')
    expect(rendered).toContain('Claim.')
    expect(rendered).toContain('More.')
  })

  it('tolerates a truncated marker mid-stream without throwing', () => {
    const { segments } = parseCitations('Partial answer [[pb:aaaa', VALID)
    expect(segments.length).toBeGreaterThan(0)
    expect(() => segments.map((s) => s)).not.toThrow()
  })

  it('reports each distinct invalid id once', () => {
    const bogus = 'cccccccc-9999-9999-9999-999999999999'
    const { invalidIds } = parseCitations(`A[[pb:${bogus}]]B[[pb:${bogus}]]`, VALID)
    expect(invalidIds).toEqual([bogus])
  })
})
