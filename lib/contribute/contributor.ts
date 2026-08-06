import type { SupabaseClient } from '@supabase/supabase-js'
import { normalizeName } from '@/lib/import/normalize'

/**
 * Whether an existing `contributors` row should have its email written.
 *
 * `contributors.email` is what the Hive directory renders as the "reach out
 * to them" link, but `resolveContributorId` never set it, so every row the
 * app created carries null. Rather than a one-off migration that could only
 * fix rows existing at the time, the value is backfilled the next time its
 * owner contributes — which is also the only moment we know their email.
 *
 * Never overwrites an email that is already there: an imported row's address
 * came from the source sheet and is more authoritative than the auth session,
 * which can differ if someone signs up with a second address.
 */
export function needsEmailBackfill(
  existing: { email: string | null },
  email: string | null,
): boolean {
  if (!email?.trim()) return false
  return !existing.email?.trim()
}

/**
 * Resolve — or create — the contributors row bound to the signed-in user's
 * own account, so an in-app contribution shows a real name in the library
 * and the hive directory exactly like an imported one.
 *
 * Matched strictly by `profile_id = user.id` — never by name. Two different
 * accounts sharing a display name (e.g. one signs up as "Thomas Zang", and a
 * sheet-imported contributor is already named "Thomas Zang") get two
 * distinct contributors rows. Silently merging them would publish a
 * stranger's contribution under a real person's name, email, and bio.
 *
 * Lives here rather than in a `'use server'` action file: every export from
 * such a file gets an id in the server-action manifest, and this helper's
 * only reachable callers are other server-side modules (`submitPlaybook`,
 * the ingest save route) — it has no reason to be a directly invocable
 * endpoint.
 */
export async function resolveContributorId(
  supabase: SupabaseClient,
  userId: string,
  displayName: string,
  email: string | null,
): Promise<string | null> {
  const { data: existing } = await supabase
    .from('contributors')
    .select('id, email')
    .eq('profile_id', userId)
    .maybeSingle()
  if (existing) {
    // Best-effort: a contributor row that predates email being recorded gets
    // it filled in on its owner's next contribution. A failure here must not
    // fail the contribution itself — the playbook is what the founder came to
    // submit, and an unreachable contributor is the status quo, not a regression.
    const trimmedEmail = email?.trim()
    if (trimmedEmail && needsEmailBackfill({ email: (existing.email as string | null) ?? null }, trimmedEmail)) {
      await supabase
        .from('contributors')
        .update({ email: trimmedEmail })
        .eq('id', existing.id as string)
    }
    return existing.id as string
  }

  const normalized = normalizeName(displayName)
  if (!normalized) return null

  // `normalized_name` is `unique not null` and the importer's own upsert
  // (lib/import/playbooks.ts, onConflict: 'normalized_name') depends on that
  // uniqueness, so it cannot be dropped or reused as-is. An app-created
  // contributor's name can collide with an imported one (e.g. two different
  // "Thomas Zang"s), so suffix the profile id onto the normalized name —
  // collision-free by construction, since profile ids are unique, and never
  // collides with an imported row, since imported names never contain "#".
  // normalized_name is an internal dedup key only — never displayed, grouped
  // on, or looked up by anything else in the app — so the suffix is safe.
  // Do not strip it "for tidiness"; that reintroduces the collision.
  const { data: created, error } = await supabase
    .from('contributors')
    .insert({
      name: displayName.trim(),
      normalized_name: `${normalized}#${userId}`,
      profile_id: userId,
      email: email?.trim() || null,
    })
    .select('id')
    .single()
  if (!error && created) return created.id as string

  // Two concurrent submissions can both miss the `existing` select above and
  // both reach this insert; the second hits the profile_id unique
  // constraint and lands here. Re-check once for the row the other request
  // just created instead of giving up and publishing unattributed.
  const { data: retryExisting } = await supabase
    .from('contributors')
    .select('id')
    .eq('profile_id', userId)
    .maybeSingle()
  return retryExisting ? (retryExisting.id as string) : null
}

/** What `deleteOrphanedPlaybook` learned, and the user-facing message that fits it. */
export type OrphanRollback = { removed: boolean; error: string }

/**
 * Delete a playbook whose motions or assets insert failed. Under RLS, a
 * DELETE that matches no row the caller is permitted to delete returns
 * success with zero rows affected — it does not error — so the result must
 * be inspected, not just awaited, or a failed rollback is indistinguishable
 * from a successful one and the orphan sits published in the library while
 * the user is told nothing was saved.
 */
export async function deleteOrphanedPlaybook(
  supabase: SupabaseClient,
  playbookId: string,
): Promise<OrphanRollback> {
  const { data: removed } = await supabase
    .from('playbooks')
    .delete()
    .eq('id', playbookId)
    .select('id')
  if (removed?.length === 1) {
    return {
      removed: true,
      error: 'Something went wrong saving your playbook. Nothing was saved — try again.',
    }
  }
  return {
    removed: false,
    error:
      'Something went wrong finishing your playbook. It was created but may be incomplete — contact the workspace owner.',
  }
}
