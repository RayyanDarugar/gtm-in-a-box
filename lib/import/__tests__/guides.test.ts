import { describe, expect, it } from 'vitest'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { loadGuides } from '@/lib/import/guides'

describe('loadGuides', () => {
  it('maps each markdown file to its jtbd slug', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'guides-'))
    await writeFile(path.join(dir, 'website-and-landing-pages.md'), '# Landing pages')
    const guides = await loadGuides(dir)
    expect(guides.get('website-and-landing-pages')).toBe('# Landing pages')
  })

  it('ignores non-markdown files', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'guides-'))
    await writeFile(path.join(dir, '.gitkeep'), '')
    await writeFile(path.join(dir, 'notes.txt'), 'ignore me')
    expect((await loadGuides(dir)).size).toBe(0)
  })

  it('returns an empty map when the directory does not exist', async () => {
    const guides = await loadGuides(path.join(tmpdir(), 'definitely-not-here'))
    expect(guides.size).toBe(0)
  })
})
