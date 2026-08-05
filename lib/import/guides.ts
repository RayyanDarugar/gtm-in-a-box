import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { SupabaseClient } from '@supabase/supabase-js'

/** Reads content/guides/<slug>.md into a slug → markdown map. Missing dir is fine. */
export async function loadGuides(dir: string): Promise<Map<string, string>> {
  const guides = new Map<string, string>()
  let entries: string[]
  try {
    entries = await readdir(dir)
  } catch {
    return guides
  }
  for (const entry of entries) {
    if (!entry.endsWith('.md')) continue
    const slug = entry.replace(/\.md$/, '')
    guides.set(slug, await readFile(path.join(dir, entry), 'utf8'))
  }
  return guides
}

export async function applyGuides(
  db: SupabaseClient,
  guides: Map<string, string>,
): Promise<number> {
  let applied = 0
  for (const [slug, md] of guides) {
    // Published only: writing a guide into a pending proposal would put sheet
    // content on a row the owner has not approved yet.
    const { error, count } = await db
      .from('jtbd')
      .update({ guide_md: md }, { count: 'exact' })
      .eq('slug', slug)
      .eq('status', 'published')
    if (error) throw new Error(`apply guide ${slug}: ${error.message}`)
    if (count) applied += count
  }
  return applied
}
