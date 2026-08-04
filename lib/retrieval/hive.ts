import type { SupabaseClient } from '@supabase/supabase-js'
import { confidenceRank } from '@/lib/brand'
import type { Confidence, Contributor } from '@/lib/types'

export interface HiveRow {
  contributor: Contributor | null
  jtbd_title: string
  jtbd_slug: string
  confidence: Confidence | null
}

export interface HiveEntry {
  contributor: Contributor
  jtbdTitle: string
  jtbdSlug: string
  playbookCount: number
  topConfidence: Confidence | null
}

export function buildHiveEntries(rows: HiveRow[]): HiveEntry[] {
  const byKey = new Map<string, HiveEntry>()

  for (const r of rows) {
    if (!r.contributor) continue
    const key = `${r.contributor.id}|${r.jtbd_slug}`
    const existing = byKey.get(key)
    if (existing) {
      existing.playbookCount += 1
      if (confidenceRank(r.confidence) > confidenceRank(existing.topConfidence)) {
        existing.topConfidence = r.confidence
      }
    } else {
      byKey.set(key, {
        contributor: r.contributor,
        jtbdTitle: r.jtbd_title,
        jtbdSlug: r.jtbd_slug,
        playbookCount: 1,
        topConfidence: r.confidence,
      })
    }
  }

  return [...byKey.values()].sort((a, b) => {
    const c = confidenceRank(b.topConfidence) - confidenceRank(a.topConfidence)
    if (c !== 0) return c
    if (b.playbookCount !== a.playbookCount) return b.playbookCount - a.playbookCount
    return a.contributor.name.localeCompare(b.contributor.name)
  })
}

/** Published playbooks only — a quarantined row must not put someone's name on the board. */
export async function getHiveDirectory(db: SupabaseClient): Promise<HiveEntry[]> {
  const { data, error } = await db
    .from('playbooks')
    .select('confidence, contributors ( id, name, normalized_name, email, bio ), jtbd ( title, slug )')
    .eq('status', 'published')
  if (error) throw new Error(`getHiveDirectory: ${error.message}`)

  const rows: HiveRow[] = (data ?? []).map((r) => {
    const rec = r as Record<string, unknown>
    const j = rec.jtbd as { title: string; slug: string } | null
    return {
      contributor: (rec.contributors as Contributor | null) ?? null,
      jtbd_title: j?.title ?? 'Unknown',
      jtbd_slug: j?.slug ?? 'unknown',
      confidence: (rec.confidence as Confidence | null) ?? null,
    }
  })

  return buildHiveEntries(rows)
}
