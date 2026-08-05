import type { SupabaseClient } from '@supabase/supabase-js'
import { STAGE_GROUP_OPTIONS } from '@/lib/contribute/category-form'
import { getJtbdList } from '@/lib/retrieval/jtbd'
import { createServiceClient } from '@/lib/supabase/service'

export type BandCount = { band: string; count: number }
export type ChatSummary = { id: string; title: string | null }

export type ShellNav = {
  bands: BandCount[]
  chats: ChatSummary[]
  /** Always 0 for non-admins — the count is never fetched for them. */
  pendingProposals: number
}

/** How many recent conversations the sidebar lists. */
const CHAT_LIMIT = 8

/**
 * Job counts per stage band, in the same order the library grid uses.
 *
 * Bands outside the canonical eight can exist — an approved category proposal
 * carries whatever band the owner picked — so they are kept and sorted last
 * rather than dropped, which would hide real jobs from the sidebar.
 */
export function groupBandCounts(jtbds: { stage_group: string }[]): BandCount[] {
  const counts = new Map<string, number>()
  for (const j of jtbds) {
    counts.set(j.stage_group, (counts.get(j.stage_group) ?? 0) + 1)
  }

  const canonical = STAGE_GROUP_OPTIONS as readonly string[]
  const rank = (band: string) => {
    const i = canonical.indexOf(band)
    return i === -1 ? canonical.length : i
  }

  return [...counts.entries()]
    .map(([band, count]) => ({ band, count }))
    .sort((a, b) => rank(a.band) - rank(b.band) || a.band.localeCompare(b.band))
}

/** Recent conversations for this org. RLS scopes them; no org filter needed. */
async function getRecentChats(db: SupabaseClient): Promise<ChatSummary[]> {
  const { data, error } = await db
    .from('chats')
    .select('id, title')
    .order('created_at', { ascending: false })
    .limit(CHAT_LIMIT)
  if (error) throw new Error(`getRecentChats: ${error.message}`)
  return (data ?? []).map((r) => ({ id: r.id as string, title: r.title as string | null }))
}

/**
 * Everything the sidebar renders, in one batch.
 *
 * Throws. The layout wraps this and degrades to a reduced sidebar rather than
 * taking down the page inside it.
 */
export async function getShellNav(
  db: SupabaseClient,
  opts: { admin: boolean },
): Promise<ShellNav> {
  const [jtbds, chats] = await Promise.all([getJtbdList(db), getRecentChats(db)])

  let pendingProposals = 0
  if (opts.admin) {
    // RLS on jtbd exposes a proposal only to whoever filed it, so an owner
    // counting through the request client would see only their own. The caller
    // has already passed isAdmin before setting this flag.
    const { count, error } = await createServiceClient()
      .from('jtbd')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'proposed')
    if (error) throw new Error(`getPendingProposalCount: ${error.message}`)
    pendingProposals = count ?? 0
  }

  return { bands: groupBandCounts(jtbds), chats, pendingProposals }
}
