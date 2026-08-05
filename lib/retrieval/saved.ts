import type { SupabaseClient } from '@supabase/supabase-js'
import { PLAYBOOK_SELECT, mapPlaybookRow } from '@/lib/retrieval/jtbd'
import type { PlaybookWithRelations } from '@/lib/types'

/** The ids the signed-in founder has bookmarked. RLS scopes the table to
 *  `profile_id = auth.uid()`, so no explicit filter is needed here. */
export async function getSavedPlaybookIds(db: SupabaseClient): Promise<Set<string>> {
  const { data, error } = await db.from('saved_playbooks').select('playbook_id')
  if (error) throw new Error(`getSavedPlaybookIds: ${error.message}`)
  return new Set((data ?? []).map((r) => r.playbook_id as string))
}

export type SavedPlaybook = {
  savedAt: string
  jtbd: { slug: string; title: string }
  playbook: PlaybookWithRelations
}

/**
 * Every playbook the founder has bookmarked, most recently saved first, each
 * paired with the job it answers so the saved-playbooks page can label and
 * link back to it. A playbook that has since been unpublished or deleted is
 * silently dropped — the bookmark row survives (nothing deletes it), but
 * there is nothing safe to show for it.
 */
export async function getSavedPlaybooks(db: SupabaseClient): Promise<SavedPlaybook[]> {
  const { data: saved, error } = await db
    .from('saved_playbooks')
    .select('playbook_id, created_at')
    .order('created_at', { ascending: false })
  if (error) throw new Error(`getSavedPlaybooks: ${error.message}`)
  if (!saved?.length) return []

  const ids = saved.map((s) => s.playbook_id as string)
  const savedAtById = new Map(saved.map((s) => [s.playbook_id as string, s.created_at as string]))

  const { data: rows, error: pErr } = await db
    .from('playbooks')
    .select(`${PLAYBOOK_SELECT}, jtbd ( slug, title )`)
    .in('id', ids)
    .eq('status', 'published')
  if (pErr) throw new Error(`getSavedPlaybooks: ${pErr.message}`)

  const byId = new Map(
    (rows ?? []).map((r) => [(r as Record<string, unknown>).id as string, r]),
  )

  return ids
    .filter((id) => byId.has(id))
    .map((id) => {
      const row = byId.get(id) as Record<string, unknown>
      const jtbd = row.jtbd as { slug: string; title: string }
      return {
        savedAt: savedAtById.get(id)!,
        jtbd: { slug: jtbd.slug, title: jtbd.title },
        playbook: mapPlaybookRow(row),
      }
    })
}
