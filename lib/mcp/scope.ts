import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * The two correctness predicates for the MCP server, and nothing else.
 *
 * MCP tools run on the service-role client, which bypasses RLS entirely. These
 * filters are therefore the whole guarantee, not a second opinion on top of a
 * database policy. Do not inline either of them into a tool, and do not
 * describe these tools anywhere as RLS-protected — they are not.
 *
 * Neither predicate is about secrecy. Drafts carry [NEED FROM YOU] markers and
 * model-guessed fields, so leaking them into shared reads fills every
 * founder's library with everyone else's unfinished work. Context docs feed
 * every brief, chat turn and suggestion, so crossing them between orgs
 * produces briefs that confidently advise a company using someone else's
 * positioning.
 */

/** Drafts are visible to their author alone. */
export async function getMyDrafts(db: SupabaseClient, profileId: string) {
  const { data, error } = await db
    .from('playbooks')
    .select('id, one_sentence, jtbd_id, confidence, created_at, updated_at')
    .eq('created_by', profileId)
    .eq('status', 'needs_review')
    .order('created_at', { ascending: false })
  if (error) throw new Error(`Could not read your drafts: ${error.message}`)
  return data ?? []
}

/** Context belongs to one org. */
export async function getOrgContext(db: SupabaseClient, orgId: string) {
  const { data, error } = await db
    .from('org_context_docs')
    .select('id, label, kind, source_url, created_at')
    .eq('org_id', orgId)
    .order('created_at', { ascending: false })
  if (error) throw new Error(`Could not read your company context: ${error.message}`)
  return data ?? []
}

export async function addOrgContext(
  db: SupabaseClient,
  orgId: string,
  doc: { label: string; extractedText: string },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { data, error } = await db
    .from('org_context_docs')
    .insert({
      org_id: orgId,
      // NOT NULL with a check constraint of ('upload', 'url'). Text filed
      // through MCP is neither fetched from a URL nor stored as a file, and
      // 'upload' is the closer of the two — it is content we hold, and
      // source_url stays null as it does for a real upload.
      kind: 'upload',
      label: doc.label,
      extracted_text: doc.extractedText,
    })
    .select('id')
    .single()
  if (error || !data) {
    return { ok: false, error: error?.message ?? 'Could not file that document.' }
  }
  return { ok: true, id: (data as { id: string }).id }
}

export async function removeOrgContext(
  db: SupabaseClient,
  orgId: string,
  docId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  // .select('id') is what makes the zero-rows case detectable: a DELETE
  // matching nothing succeeds with no rows rather than erroring.
  const { data, error } = await db
    .from('org_context_docs')
    .delete()
    .eq('id', docId)
    .eq('org_id', orgId)
    .select('id')
  if (error) return { ok: false, error: error.message }
  if (!data || (data as unknown[]).length === 0) {
    return { ok: false, error: 'No such document.' }
  }
  return { ok: true }
}
