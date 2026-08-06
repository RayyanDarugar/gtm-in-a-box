import type { SupabaseClient } from '@supabase/supabase-js'
import { STAGE_GROUP_OPTIONS } from '@/lib/contribute/category-form'
import { getJtbdList } from '@/lib/retrieval/jtbd'
import { isMissingRelationError } from '@/lib/retrieval/projects'
import { getToolCategoryCounts, type ToolCategoryCount } from '@/lib/retrieval/tools'
import { createServiceClient } from '@/lib/supabase/service'
import type { Turn } from '@/lib/chat-turn'

export type BandCount = { band: string; count: number }
export type ChatSummary = { id: string; title: string | null }
export type ProjectSummary = { id: string; goal: string }

export type ShellNav = {
  bands: BandCount[]
  chats: ChatSummary[]
  projects: ProjectSummary[]
  /** Always 0 for non-admins — the count is never fetched for them. */
  pendingProposals: number
  savedPlaybookCount: number
  toolCategories: ToolCategoryCount[]
}

/** How many recent conversations the sidebar lists. */
const CHAT_LIMIT = 8

/** How many active projects the sidebar lists. */
const PROJECT_LIMIT = 8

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

/** Active projects for this org, most recent first. RLS scopes them. */
async function getActiveProjects(db: SupabaseClient): Promise<ProjectSummary[]> {
  const { data, error } = await db
    .from('projects')
    .select('id, goal')
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(PROJECT_LIMIT)
  if (error) throw new Error(`getActiveProjects: ${error.message}`)
  return (data ?? []).map((r) => ({ id: r.id as string, goal: r.goal as string }))
}

/** How many playbooks the signed-in founder has bookmarked. RLS scopes
 *  `saved_playbooks` to `profile_id = auth.uid()`, so this is personal, not
 *  org-wide, unlike every other count on this nav.
 *
 *  Deliberately `.select(..., { count: 'exact' }).limit(0)` rather than
 *  `head: true`: a HEAD request never carries a response body, and
 *  postgrest-js's error parsing does `JSON.parse` on that empty body and
 *  falls back — on *any* parse failure — to reporting `status: 204,
 *  error: null`. That silently turns every HEAD failure into a false
 *  success, and for a real (non-404) failure the same fallback still
 *  produces an `error` with no `code`, which would fail the
 *  isMissingRelationError check below and throw an empty, undebuggable
 *  message. `.limit(0)` gets the same "count with no rows" result over a
 *  normal response, so real error codes survive.
 *
 *  Stays tolerant of a missing `saved_playbooks` relation (PGRST205/42P01)
 *  rather than throwing, even though the migration is applied on the
 *  primary database: this call sits inside getShellNav's Promise.all, so an
 *  unhandled error here would degrade the *entire* sidebar — bands, chats,
 *  projects, everything — not just the saved count, and a fresh database or
 *  migrations applied out of order can still land in that window. See
 *  isMissingRelationError in lib/retrieval/projects.ts for the two codes
 *  this tolerates and why. Any other error still throws. */
async function getSavedPlaybookCount(db: SupabaseClient): Promise<number> {
  const { count, error } = await db
    .from('saved_playbooks')
    .select('id', { count: 'exact' })
    .limit(0)
  if (error) {
    if (isMissingRelationError(error.code)) return 0
    throw new Error(`getSavedPlaybookCount: ${error.message}`)
  }
  return count ?? 0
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
  const [jtbds, chats, projects, savedPlaybookCount, toolCategories] = await Promise.all([
    getJtbdList(db),
    getRecentChats(db),
    getActiveProjects(db),
    getSavedPlaybookCount(db),
    getToolCategoryCounts(db),
  ])

  let pendingProposals = 0
  if (opts.admin) {
    // RLS on jtbd exposes a proposal only to whoever filed it, so an owner
    // counting through the request client would see only their own. The caller
    // has already passed isAdmin before setting this flag.
    //
    // `.limit(0)` rather than `head: true` — see getSavedPlaybookCount above
    // for why a HEAD request's bodyless response makes postgrest-js mask
    // real error codes.
    const { count, error } = await createServiceClient()
      .from('jtbd')
      .select('id', { count: 'exact' })
      .eq('status', 'proposed')
      .limit(0)
    if (error) throw new Error(`getPendingProposalCount: ${error.message}`)
    pendingProposals = count ?? 0
  }

  return {
    bands: groupBandCounts(jtbds),
    chats,
    projects,
    pendingProposals,
    savedPlaybookCount,
    toolCategories,
  }
}

/** Pulls the citation ids off one message's `citations` column, tolerating
 *  anything the JSONB column might actually contain: null, a non-array value,
 *  or non-string entries mixed into an otherwise valid array. */
function citationIds(citations: unknown): string[] {
  return Array.isArray(citations)
    ? citations.filter((v): v is string => typeof v === 'string')
    : []
}

/**
 * Turns stored messages into rendered Turns, re-deriving each one's valid
 * citation ids from `slugById`. The caller restricts `slugById` to ids that
 * still resolve to a published playbook, so filtering against it here is what
 * makes a citation to something since unpublished, quarantined, or deleted
 * quietly stop being a link on reload — the same rule the live chat path
 * follows. Pulled out of `getChatWithMessages` so this citation-integrity
 * logic is testable without a database.
 */
export function buildTurns(
  messages: { role: string; content: string; citations: unknown }[],
  slugById: Record<string, string>,
): Turn[] {
  return messages.map((m) => {
    const ids = citationIds(m.citations)
    // Only ids that still resolve to a published playbook stay valid.
    const validIds = ids.filter((id) => slugById[id])
    return {
      role: m.role as 'user' | 'assistant',
      content: m.content,
      validIds,
      slugById,
    }
  })
}

/**
 * One conversation and its turns, oldest first. Returns null when the id does
 * not resolve under RLS — a chat belonging to another org is indistinguishable
 * from one that does not exist, which is the correct thing to leak.
 *
 * Citations survive a reload. `messages.citations` already stores the playbook
 * ids that were injected for each answer, so the ids are re-validated here and
 * their category slugs looked up to rebuild the links. Restricting that lookup
 * to published playbooks means a citation to something since unpublished or
 * quarantined quietly stops being a link, which is the same rule the live path
 * follows.
 */
export async function getChatWithMessages(
  db: SupabaseClient,
  chatId: string,
): Promise<{ title: string | null; turns: Turn[] } | null> {
  const { data: chat, error: chatErr } = await db
    .from('chats').select('id, title').eq('id', chatId).maybeSingle()
  if (chatErr) throw new Error(`getChatWithMessages: ${chatErr.message}`)
  if (!chat) return null

  const { data: rows, error } = await db
    .from('messages')
    .select('role, content, citations')
    .eq('chat_id', chatId)
    .order('created_at', { ascending: true })
  if (error) throw new Error(`getChatWithMessages: ${error.message}`)
  const messages = rows ?? []

  const citedIds = [...new Set(messages.flatMap((m) => citationIds(m.citations)))]

  const slugById: Record<string, string> = {}
  if (citedIds.length) {
    const { data: pbs, error: pbErr } = await db
      .from('playbooks')
      .select('id, jtbd ( slug )')
      .in('id', citedIds)
      .eq('status', 'published')
    if (pbErr) throw new Error(`getChatWithMessages: ${pbErr.message}`)
    for (const row of pbs ?? []) {
      const rec = row as Record<string, unknown>
      const slug = (rec.jtbd as { slug: string } | null)?.slug
      if (slug) slugById[rec.id as string] = slug
    }
  }

  const turns = buildTurns(
    messages.map((m) => ({ role: m.role as string, content: m.content as string, citations: m.citations })),
    slugById,
  )

  return { title: chat.title as string | null, turns }
}
