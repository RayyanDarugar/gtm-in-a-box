import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MAX_INPUT_CHARS, extractFromPdf, extractFromText } from '@/lib/ingest/extract-text'

/**
 * Builds a minimal, valid, uncompressed PDF whose single page renders one
 * `Tj` string operator containing `text`. Used only to construct an
 * over-budget PDF in memory for the budget test below — not written to
 * disk, since a fixture that large would bloat the repo for no benefit
 * over generating it on the fly.
 *
 * The MediaBox is sized to the text: pdf.js's text-content extraction
 * drops glyphs positioned past the page's right edge (it clips to the
 * page, not just the render viewport), so a long single-line string on a
 * standard 612pt-wide page comes back truncated at ~90 characters even
 * though the content stream holds it all.
 */
function buildPdfWithText(text: string): Uint8Array {
  const content = `BT\n/F1 12 Tf\n72 700 Td\n(${text}) Tj\nET`
  const pageWidth = text.length * 8 + 1000
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ]

  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((obj, i) => {
    offsets.push(pdf.length)
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`
  })

  const xrefStart = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n`
  pdf += '0000000000 65535 f \n'
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`

  return new Uint8Array(Buffer.from(pdf, 'latin1'))
}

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
  const fixture = (name: string) =>
    new Uint8Array(readFileSync(join(process.cwd(), 'lib/ingest/fixtures', name)))

  it('pulls the text layer out of a real PDF', async () => {
    const result = await extractFromPdf(fixture('two-line.pdf'))
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.detail)
    expect(result.text).toContain('Stack-first prospecting')
  })

  // Four bytes of "%PDF" with nothing after it is not a parseable document —
  // this exercises the catch block, not the empty-text-layer branch below.
  it('reports a parse failure for an unparsable PDF', async () => {
    const garbage = await extractFromPdf(new Uint8Array([0x25, 0x50, 0x44, 0x46]))
    expect(garbage.ok).toBe(false)
    if (garbage.ok) throw new Error('expected failure')
    expect(garbage.reason).toBe('no-text-layer')
    expect(garbage.detail).toContain('Could not read this PDF')
  })

  // A scanned deck is the most likely real failure, and "extraction failed"
  // would send the user looking for a bug instead of pasting the text. This
  // is a structurally valid PDF with an empty content stream — no text
  // operators at all — so it must reach the `joined.trim()` branch rather
  // than the parse-failure catch above; pinning on `detail` (not just
  // `reason`, which both branches share) is what makes that branch load-
  // bearing.
  it('reports a missing text layer distinctly from a parse failure', async () => {
    const blank = await extractFromPdf(fixture('no-text-layer.pdf'))
    expect(blank.ok).toBe(false)
    if (blank.ok) throw new Error('expected failure')
    expect(blank.reason).toBe('no-text-layer')
    expect(blank.detail).toContain('no selectable text')
  })

  it('rejects a PDF whose text layer is over budget', async () => {
    const oversized = buildPdfWithText('x'.repeat(MAX_INPUT_CHARS + 10_000))
    const result = await extractFromPdf(oversized)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected failure')
    expect(result.reason).toBe('too-long')
  })
})
