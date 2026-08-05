import type { SupabaseClient } from '@supabase/supabase-js'
import { confidenceRank } from '@/lib/brand'
import type {
  Confidence,
  Contributor,
  Jtbd,
  MotionSlug,
  PlaybookWithRelations,
} from '@/lib/types'
import { UNCATEGORIZED_SLUG } from '@/lib/import/seed'

/** Only published categories are part of the product. Proposals are invisible
 *  until the owner approves them — they must never reach the library grid,
 *  the classification catalog, or a brief. */
export const PUBLISHED_JTBD_FILTER = 'published'

export const PLAYBOOK_SELECT = `
  *,
  contributors ( id, name, email, bio ),
  assets ( id, playbook_id, url, label, kind ),
  playbook_motions ( motion_slug )
`

export function mapPlaybookRow(row: unknown): PlaybookWithRelations {
  const r = row as Record<string, unknown> & {
    contributors: Contributor | null
    assets: PlaybookWithRelations['assets'] | null
    playbook_motions: { motion_slug: MotionSlug }[] | null
  }
  // PostgREST does not guarantee embedded-row order. Sort by id so the
  // corpus serialization (and its cache prefix / hash) is stable across
  // re-imports, which delete and reinsert every asset row.
  const assets = [...(r.assets ?? [])].sort((a, b) => a.id.localeCompare(b.id))
  return {
    ...(r as unknown as PlaybookWithRelations),
    contributor: r.contributors ?? null,
    assets,
    motions: (r.playbook_motions ?? []).map((m) => m.motion_slug),
  }
}

export type JtbdSummary = Jtbd & {
  playbook_count: number
  top_confidence: Confidence | null
  /** Motions pulled in from this category's published playbooks (de-duped, sorted). */
  motions: string[]
}

/** All library-visible jobs with coverage stats. Excludes the admin bucket. */
export async function getJtbdList(db: SupabaseClient): Promise<JtbdSummary[]> {
  const { data: jtbdRows, error } = await db
    .from('jtbd')
    .select('*')
    .neq('slug', UNCATEGORIZED_SLUG)
    .eq('status', PUBLISHED_JTBD_FILTER)
    .order('sort_order')
  if (error) throw new Error(`getJtbdList: ${error.message}`)

  const { data: pbRows, error: pErr } = await db
    .from('playbooks')
    .select('jtbd_id, confidence, playbook_motions ( motion_slug )')
    .eq('status', 'published')
  if (pErr) throw new Error(`getJtbdList playbooks: ${pErr.message}`)

  // Count every published playbook, but collect confidences separately —
  // a playbook with no stated confidence still counts as coverage.
  const counts = new Map<string, number>()
  const confidencesByJtbd = new Map<string, Confidence[]>()
  const motionsByJtbd = new Map<string, Set<string>>()
  for (const p of pbRows ?? []) {
    const key = p.jtbd_id as string
    counts.set(key, (counts.get(key) ?? 0) + 1)
    if (p.confidence) {
      confidencesByJtbd.set(key, [
        ...(confidencesByJtbd.get(key) ?? []),
        p.confidence as Confidence,
      ])
    }
    const motions = (p.playbook_motions ?? []) as { motion_slug: MotionSlug }[] | null
    if (motions?.length) {
      const set = motionsByJtbd.get(key) ?? new Set<string>()
      for (const m of motions) set.add(m.motion_slug)
      motionsByJtbd.set(key, set)
    }
  }

  return (jtbdRows ?? []).map((j) => {
    const id = j.id as string
    const top = (confidencesByJtbd.get(id) ?? []).reduce<Confidence | null>(
      (best, c) => (confidenceRank(c) > confidenceRank(best) ? c : best),
      null,
    )
    return {
      ...(j as Jtbd),
      playbook_count: counts.get(id) ?? 0,
      top_confidence: top,
      motions: [...(motionsByJtbd.get(id) ?? [])].sort(),
    }
  })
}

export async function getJtbdBySlug(
  db: SupabaseClient,
  slug: string,
): Promise<Jtbd | null> {
  if (slug === UNCATEGORIZED_SLUG) return null
  const { data, error } = await db
    .from('jtbd')
    .select('*')
    .eq('slug', slug)
    .eq('status', PUBLISHED_JTBD_FILTER)
    .maybeSingle()
  if (error) throw new Error(`getJtbdBySlug: ${error.message}`)
  return (data as Jtbd) ?? null
}

/** Published playbooks only. needs_review rows must never reach a prompt. */
export async function getPlaybooksForJtbd(
  db: SupabaseClient,
  jtbdId: string,
): Promise<PlaybookWithRelations[]> {
  const { data, error } = await db
    .from('playbooks')
    .select(PLAYBOOK_SELECT)
    .eq('jtbd_id', jtbdId)
    .eq('status', 'published')
  if (error) throw new Error(`getPlaybooksForJtbd: ${error.message}`)
  return (data ?? []).map(mapPlaybookRow)
}

export interface JtbdProposal extends Jtbd {
  status: string
  proposed_by: string | null
  /** Why the proposer thinks an existing category does not cover this. Owner-
   *  facing only, and cleared on approval — never the public `guide_md`. */
  proposal_rationale: string | null
}

/** Proposals only. Used by the owner-gated review screen. */
export async function getProposals(db: SupabaseClient): Promise<JtbdProposal[]> {
  const { data, error } = await db
    .from('jtbd')
    .select('*')
    .eq('status', 'proposed')
    .order('title')
  if (error) throw new Error(`getProposals: ${error.message}`)
  return (data ?? []) as JtbdProposal[]
}
