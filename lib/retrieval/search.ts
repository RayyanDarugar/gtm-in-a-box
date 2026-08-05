import type { SupabaseClient } from '@supabase/supabase-js'
import { MOTIONS, type MotionSlug } from '@/lib/types'
import type { JtbdSummary } from '@/lib/retrieval/jtbd'

const MOTION_LABELS: Record<MotionSlug, string> = Object.fromEntries(
  MOTIONS.map((m) => [m.slug, m.label]),
) as Record<MotionSlug, string>

export interface PlaybookSearchRow {
  id: string
  jtbd_id: string
  one_sentence: string
  use_when: string | null
  motion_raw: string | null
  motions: MotionSlug[]
}

/**
 * Lightweight playbook fields for client-side search — no relations, no full corpus.
 *
 * Scoped to playbooks whose category is published as well as the playbook
 * itself. searchLibrary only ever reports categories it was handed, so an
 * unapproved one could not surface either way — but without the inner join the
 * text of its playbooks would still ship to every client in the page payload.
 */
export async function getPlaybookSearchIndex(
  db: SupabaseClient,
): Promise<PlaybookSearchRow[]> {
  const { data, error } = await db
    .from('playbooks')
    .select(
      'id, jtbd_id, one_sentence, use_when, motion_raw, playbook_motions ( motion_slug ), jtbd!inner ( status )',
    )
    .eq('status', 'published')
    .eq('jtbd.status', 'published')
  if (error) throw new Error(`getPlaybookSearchIndex: ${error.message}`)

  return (data ?? []).map((row) => {
    const r = row as unknown as PlaybookSearchRow & {
      playbook_motions: { motion_slug: MotionSlug }[] | null
    }
    return {
      id: r.id,
      jtbd_id: r.jtbd_id,
      one_sentence: r.one_sentence,
      use_when: r.use_when,
      motion_raw: r.motion_raw,
      motions: (r.playbook_motions ?? []).map((m) => m.motion_slug),
    }
  })
}

export interface JtbdSearchResult {
  jtbd: JtbdSummary
  matchedPlaybookCount: number
}

function normalize(s: string): string {
  return s.toLowerCase().trim()
}

function tokenize(query: string): string[] {
  return normalize(query).split(/\s+/).filter(Boolean)
}

function matchesAllTerms(haystack: string, terms: string[]): boolean {
  const h = normalize(haystack)
  return terms.every((t) => h.includes(t))
}

function playbookHaystack(p: PlaybookSearchRow): string {
  const motionLabels = p.motions.map((m) => MOTION_LABELS[m] ?? m).join(' ')
  return [p.one_sentence, p.use_when, p.motion_raw, motionLabels].filter(Boolean).join(' ')
}

/**
 * Matches a JTBD if its own title/description matches, or if any of its
 * playbooks match. All query terms must match somewhere in the haystack
 * (order-independent), so "cold outreach" matches text containing both
 * words in any order — no fuzzy scoring, no external search index.
 */
export function searchLibrary(
  jtbds: JtbdSummary[],
  playbooks: PlaybookSearchRow[],
  query: string,
): JtbdSearchResult[] {
  const terms = tokenize(query)
  if (terms.length === 0) {
    return jtbds.map((jtbd) => ({ jtbd, matchedPlaybookCount: 0 }))
  }

  const playbooksByJtbd = new Map<string, PlaybookSearchRow[]>()
  for (const p of playbooks) {
    playbooksByJtbd.set(p.jtbd_id, [...(playbooksByJtbd.get(p.jtbd_id) ?? []), p])
  }

  const results: JtbdSearchResult[] = []
  for (const jtbd of jtbds) {
    const jtbdMatches = matchesAllTerms(`${jtbd.title} ${jtbd.so_that}`, terms)
    const matchingPlaybooks = (playbooksByJtbd.get(jtbd.id) ?? []).filter((p) =>
      matchesAllTerms(playbookHaystack(p), terms),
    )
    if (jtbdMatches || matchingPlaybooks.length > 0) {
      results.push({ jtbd, matchedPlaybookCount: matchingPlaybooks.length })
    }
  }
  return results
}
