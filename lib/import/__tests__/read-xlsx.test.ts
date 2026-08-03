import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { readWorkbook } from '@/lib/import/read-xlsx'

// The filename contains an en-dash (U+2013) followed by a NON-BREAKING SPACE
// (U+00A0, not a regular space) before "Data Collection" — verified against
// the actual bytes on disk.
const FIXTURE = path.resolve(
  import.meta.dirname,
  '../../../brand-files/GTM In A Box – Data Collection (1).xlsx',
)

describe('readWorkbook', () => {
  it('reads the 15 canonical JTBD categories', async () => {
    const wb = await readWorkbook(FIXTURE)
    expect(wb.jtbd).toHaveLength(15)
    expect(wb.jtbd[0].title).toBe('Initial GTM strategy & market context')
    expect(wb.jtbd[0].so_that.length).toBeGreaterThan(0)
  })

  it('reads the reference companies', async () => {
    const wb = await readWorkbook(FIXTURE)
    expect(wb.companies.map((c) => c.company_id)).toContain('kana')
    expect(wb.companies.map((c) => c.company_id)).toContain('checksum')
  })

  it('skips the ~967 trailing blank rows in What I Tried', async () => {
    const wb = await readWorkbook(FIXTURE)
    expect(wb.playbooks.length).toBeGreaterThan(20)
    expect(wb.playbooks.length).toBeLessThan(200)
    expect(wb.playbooks.every((p) => (p.name ?? '').trim().length > 0)).toBe(true)
  })

  it('skips the header-description row that sits under the real header', async () => {
    const wb = await readWorkbook(FIXTURE)
    expect(wb.playbooks.some((p) => p.name === '50')).toBe(false)
  })

  it('populates the long narrative columns', async () => {
    const wb = await readWorkbook(FIXTURE)
    const withStory = wb.playbooks.find((p) => (p.what_we_tried ?? '').length > 200)
    expect(withStory).toBeDefined()
  })
})
