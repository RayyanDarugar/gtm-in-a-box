import type { SupabaseClient } from '@supabase/supabase-js'
import {
  NEW_TOOL_VALUE,
  prepareNewTool,
  prepareToolReview,
  type ToolReviewFormInput,
} from './tool-form'
import { resolveContributorId } from './contributor'
import type { WriteIdentity } from './write'

/**
 * The shared tool-review write path, called by both the contribute server
 * action and the MCP `review_tool` tool.
 *
 * Deliberately NOT a `'use server'` module and free of `next/cache`, for the
 * same reasons as `write.ts`: every export of a `'use server'` module is a
 * public endpoint, and `revalidatePath` belongs to each caller.
 */

/**
 * What to do when the caller already has a review of this tool.
 *
 * The upsert replaces every column including the prose, so it must never run
 * against a review the caller has not seen. The web proves the founder saw it
 * by echoing that review's id back in a hidden field; MCP has no form, so it
 * proves it with an explicit confirmation instead. Both arrive here as data.
 */
export type ReplacePolicy =
  /** Refuse if a review already exists. */
  | { kind: 'refuse' }
  /** The caller has confirmed the replacement out of band. */
  | { kind: 'replace' }
  /** Replace only if the existing review is the one the caller echoed back. */
  | { kind: 'ifIdMatches'; reviewId: string }

export type ToolReviewResult =
  | { ok: true; toolId: string; toolName: string; createdTool: boolean; replaced: boolean }
  | { ok: false; error: string; toolName?: string }

/** Whether `policy` authorises overwriting `existingReviewId`. Null means no
 *  review exists yet, which every policy allows — there is nothing to destroy. */
function mayReplace(existingReviewId: string | null, policy: ReplacePolicy): boolean {
  if (existingReviewId === null) return true
  if (policy.kind === 'replace') return true
  if (policy.kind === 'ifIdMatches') return policy.reviewId === existingReviewId
  return false
}

/** Reads the caller's existing review of a tool, or null. Fails closed: a
 *  failed SELECT must never be mistaken for "no review exists" and wave the
 *  destructive upsert through on a transient database error. */
export async function findMyToolReview(
  db: SupabaseClient,
  toolId: string,
  profileId: string,
): Promise<{ ok: true; reviewId: string | null } | { ok: false; error: string }> {
  const { data, error } = await db
    .from('tool_reviews')
    .select('id')
    .eq('tool_id', toolId)
    .eq('created_by', profileId)
    .maybeSingle()
  if (error) {
    console.error('findMyToolReview: lookup failed', { toolId, error })
    return { ok: false, error: 'Could not check your existing review. Try again.' }
  }
  return { ok: true, reviewId: (data?.id as string | undefined) ?? null }
}

export async function upsertToolReview(
  db: SupabaseClient,
  identity: WriteIdentity,
  value: ToolReviewFormInput,
  policy: ReplacePolicy,
): Promise<ToolReviewResult> {
  const contributorId = await resolveContributorId(
    db,
    identity.profileId,
    identity.displayName,
    // The live auth address, not profiles.email, which is written once at
    // sign-up and never updated — the Hive directory publishes this.
    identity.email,
  )

  let toolId: string
  let toolName: string
  let createdTool = false

  if (value.tool_id === NEW_TOOL_VALUE) {
    const newTool = prepareNewTool(value, identity.profileId)

    // Someone can name a tool that is already in the directory instead of
    // picking it — attach the review to that existing entry rather than
    // creating a near-duplicate.
    const { data: existingTool } = await db
      .from('tools')
      .select('id, name')
      .eq('normalized_name', newTool.normalized_name)
      .maybeSingle()

    if (existingTool) {
      toolId = existingTool.id as string
      toolName = existingTool.name as string
    } else {
      const { data: inserted, error: insertErr } = await db
        .from('tools')
        .insert(newTool)
        .select('id')
        .single()
      if (insertErr || !inserted) {
        console.error('upsertToolReview: tool insert failed', { error: insertErr })
        return { ok: false, error: 'Could not save that tool. Try again.' }
      }
      toolId = inserted.id as string
      toolName = newTool.name
      createdTool = true
    }
  } else {
    const { data: existingTool } = await db
      .from('tools')
      .select('id, name')
      .eq('id', value.tool_id)
      .maybeSingle()
    if (!existingTool) {
      return { ok: false, error: 'That tool is no longer available. Pick another.' }
    }
    toolId = existingTool.id as string
    toolName = existingTool.name as string
  }

  const existing = await findMyToolReview(db, toolId, identity.profileId)
  if (!existing.ok) return { ok: false, error: existing.error, toolName }
  if (!mayReplace(existing.reviewId, policy)) {
    return {
      ok: false,
      toolName,
      error: `You already reviewed ${toolName}. Select it to edit that review instead of submitting a new one.`,
    }
  }

  const review = prepareToolReview(value, toolId, contributorId, identity.profileId)
  // Safe to overwrite every column: mayReplace above guarantees this is either
  // a fresh review or an authorised replacement of the exact row it is about
  // to replace — never a blank submission landing on unseen prose.
  const { error: reviewErr } = await db
    .from('tool_reviews')
    .upsert(review, { onConflict: 'tool_id,created_by' })
  if (reviewErr) {
    console.error('upsertToolReview: review upsert failed', { toolId, createdTool, error: reviewErr })
    // Roll back the tool only if this call created it — an existing tool with
    // a failed review attempt must not be deleted.
    if (createdTool) {
      // Verified rather than merely awaited: a DELETE matching no row the
      // caller may delete returns success with zero rows affected.
      const { data: removed, error: rollbackErr } = await db
        .from('tools').delete().eq('id', toolId).select('id')
      if (removed?.length === 1) {
        return {
          ok: false,
          toolName,
          error: 'Something went wrong saving your review. Nothing was saved — try again.',
        }
      }
      // Empty either because RLS matched no row or because the delete itself
      // errored; those look identical, so log rollbackErr to tell them apart.
      console.error('upsertToolReview: rollback did not remove the orphaned tool', {
        toolId,
        error: rollbackErr,
      })
    }
    return { ok: false, error: 'Could not save your review. Try again.', toolName }
  }

  return { ok: true, toolId, toolName, createdTool, replaced: existing.reviewId !== null }
}
