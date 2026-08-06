import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MAX_INPUT_CHARS, extractFromPdf, extractFromText } from '@/lib/ingest/extract-text'

describe('extractFromText', () => {
  it('passes pasted text through, trimmed', () => {
    expect(extractFromText('  a transcript  ')).toEqual({ ok: true, text: 'a transcript' })
  })

  it('rejects an empty paste', () => {
    expect(extractFromText('   ')).toEqual({
      ok: false,
      reason: 'empty',
      detail: 'There is nothing to read here.',
    })
  })

  // Truncating silently would produce a worse extraction the user cannot
  // diagnose — they would see a partial playbook and not know why.
  it('rejects a document past the budget and names the size', () => {
    const result = extractFromText('x'.repeat(MAX_INPUT_CHARS + 1))
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected failure')
    expect(result.reason).toBe('too-long')
    expect(result.detail).toContain('120,000')
  })

  it('accepts a document exactly at the budget', () => {
    expect(extractFromText('x'.repeat(MAX_INPUT_CHARS)).ok).toBe(true)
  })
})

describe('extractFromPdf', () => {
  const fixture = () =>
    new Uint8Array(readFileSync(join(process.cwd(), 'lib/ingest/fixtures/two-line.pdf')))

  it('pulls the text layer out of a real PDF', async () => {
    const result = await extractFromPdf(fixture())
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.detail)
    expect(result.text).toContain('Stack-first prospecting')
  })

  // A scanned deck is the most likely real failure, and "extraction failed"
  // would send the user looking for a bug instead of pasting the text.
  it('reports a missing text layer distinctly from a parse failure', async () => {
    const blank = await extractFromPdf(new Uint8Array([0x25, 0x50, 0x44, 0x46]))
    expect(blank.ok).toBe(false)
    if (blank.ok) throw new Error('expected failure')
    expect(blank.reason).toBe('no-text-layer')
  })
})
