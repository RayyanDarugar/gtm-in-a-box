'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { isAdmin } from '@/lib/contribute/admin'
import { PUBLISHED_JTBD_FILTER } from '@/lib/retrieval/jtbd'
import type { ActionState } from '@/app/(app)/contribute/actions'

/** The only status a review action may ever touch. Approving retags a row to
 *  `published`; rejecting and merging delete it. Both are scoped to this
 *  value so no code path here can reach a live category. */
const PROPOSED_STATUS = 'proposed'

const DENIED: ActionState = { error: 'Only the workspace owner can review proposals.' }
const EXPIRED: ActionState = { error: 'Your session expired. Sign in and try again.' }
/** Fails closed: a gate that could not complete refuses, same as a denial. */
const UNVERIFIABLE: ActionState = { error: 'Could not verify your access right now. Try again.' }
const STALE: ActionState = { error: 'That proposal is no longer pending. Reload the page.' }

type AdminClient = ReturnType<typeof createServiceClient>

/**
 * Returns the admin's service client, or an error state. Never returns a
 * client to a non-admin — the service client bypasses RLS entirely.
 *
 * This is the security boundary of the whole screen, not the page render.
 * Approving or rejecting mutates the shared library for every tenant, so a
 * replayed form POST from a non-admin has to be stopped here; hiding the
 * buttons proves nothing.
 */
async function requireAdmin(): Promise<
  { ok: true; admin: AdminClient } | { ok: false; state: ActionState }
> {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { ok: false, state: EXPIRED }

    const { data: profile } = await supabase
      .from('profiles').select('email').eq('id', user.id).maybeSingle()
    if (!profile || !isAdmin(profile.email as string)) {
      return { ok: false, state: DENIED }
    }
    // Constructed only after the gate has passed, and it throws when the
    // service-role env is missing — hence the wrapper.
    return { ok: true, admin: createServiceClient() }
  } catch {
    return { ok: false, state: UNVERIFIABLE }
  }
}

function readId(formData: FormData, key: string): string | null {
  const raw = formData.get(key)
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  return trimmed.length ? trimmed : null
}

/**
 * Publish a proposal. Ordered last in the library: `sort_order` becomes one
 * past the highest published category, so an approval never renumbers or
 * displaces a seeded one.
 */
export async function approveProposal(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = readId(formData, 'id')
  if (!id) return { error: 'Missing proposal. Reload the page.' }

  const gate = await requireAdmin()
  if (!gate.ok) return gate.state

  let result: ActionState
  try {
    const { data: highest, error: maxErr } = await gate.admin
      .from('jtbd')
      .select('sort_order')
      .eq('status', PUBLISHED_JTBD_FILTER)
      .order('sort_order', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (maxErr) return { error: 'Could not approve this proposal. Try again.' }
    const sortOrder = ((highest?.sort_order as number | undefined) ?? 0) + 1

    // Scoped to `proposed` so a stale form can never re-sort a live category,
    // and `.select()` so a zero-row update is not mistaken for success.
    // proposal_rationale is cleared: it was written for the owner's review, and
    // getJtbdList/getJtbdBySlug select *, so leaving it would ship a founder's
    // private reasoning to every tenant's client payload.
    const { data: updated, error } = await gate.admin
      .from('jtbd')
      .update({
        status: PUBLISHED_JTBD_FILTER,
        sort_order: sortOrder,
        proposal_rationale: null,
      })
      .eq('id', id)
      .eq('status', PROPOSED_STATUS)
      .select('title')
    if (error) return { error: 'Could not approve this proposal. Try again.' }
    if (!updated?.length) return STALE

    result = { ok: `"${updated[0].title as string}" is now in the library.` }
  } catch {
    return { error: 'Could not approve this proposal. Try again.' }
  }

  // Outside the try/catch: the approval already landed, so a revalidation
  // failure must not be reported as a failed approval.
  // 'layout' so the shared app-shell layout re-runs too — the sidebar's
  // pending-proposal count and band counts live there, not in either page.
  revalidatePath('/dashboard', 'layout')
  revalidatePath('/admin/proposals', 'layout')
  return result
}

/** Delete a proposal outright. Scoped to `proposed` so a bug here can never
 *  remove a live category. */
export async function rejectProposal(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = readId(formData, 'id')
  if (!id) return { error: 'Missing proposal. Reload the page.' }

  const gate = await requireAdmin()
  if (!gate.ok) return gate.state

  let result: ActionState
  try {
    const { data: removed, error } = await gate.admin
      .from('jtbd')
      .delete()
      .eq('id', id)
      .eq('status', PROPOSED_STATUS)
      .select('title')
    if (error) return { error: 'Could not reject this proposal. Try again.' }
    if (!removed?.length) return STALE

    result = { ok: `"${removed[0].title as string}" was rejected and removed.` }
  } catch {
    return { error: 'Could not reject this proposal. Try again.' }
  }

  revalidatePath('/admin/proposals', 'layout')
  return result
}

/**
 * Fold a proposal into an existing published category: move any playbooks
 * filed under the proposal across, then delete it.
 *
 * The move has to happen first — `playbooks.jtbd_id` is a non-null foreign
 * key, so deleting the proposal while a playbook still points at it fails.
 */
export async function mergeProposal(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = readId(formData, 'id')
  const targetId = readId(formData, 'target_jtbd_id')
  if (!id) return { error: 'Missing proposal. Reload the page.' }
  if (!targetId) return { error: 'Choose a category to merge into.' }
  if (id === targetId) return { error: 'Choose a different category to merge into.' }

  const gate = await requireAdmin()
  if (!gate.ok) return gate.state

  let result: ActionState
  try {
    const { data: target, error: targetErr } = await gate.admin
      .from('jtbd')
      .select('title')
      .eq('id', targetId)
      .eq('status', PUBLISHED_JTBD_FILTER)
      .maybeSingle()
    if (targetErr) return { error: 'Could not merge this proposal. Try again.' }
    if (!target) return { error: 'That category is no longer available. Pick another.' }

    const { data: proposal, error: proposalErr } = await gate.admin
      .from('jtbd')
      .select('title')
      .eq('id', id)
      .eq('status', PROPOSED_STATUS)
      .maybeSingle()
    if (proposalErr) return { error: 'Could not merge this proposal. Try again.' }
    if (!proposal) return STALE

    const { error: moveErr } = await gate.admin
      .from('playbooks')
      .update({ jtbd_id: targetId })
      .eq('jtbd_id', id)
    if (moveErr) return { error: 'Could not move the strategies across. Nothing was merged.' }

    const { data: removed, error: delErr } = await gate.admin
      .from('jtbd')
      .delete()
      .eq('id', id)
      .eq('status', PROPOSED_STATUS)
      .select('id')
    if (delErr || !removed?.length) {
      return {
        error: `Strategies were moved into "${target.title as string}", but the proposal could not be removed. Reload and reject it.`,
      }
    }

    result = {
      ok: `"${proposal.title as string}" was merged into "${target.title as string}".`,
    }
  } catch {
    return { error: 'Could not merge this proposal. Try again.' }
  }

  revalidatePath('/dashboard', 'layout')
  revalidatePath('/admin/proposals', 'layout')
  return result
}
