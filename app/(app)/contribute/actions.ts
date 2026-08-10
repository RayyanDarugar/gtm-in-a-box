'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { resolveContributorId } from '@/lib/contribute/contributor'
import { parsePlaybookForm } from '@/lib/contribute/playbook-form'
import { parseCategoryForm, prepareProposal } from '@/lib/contribute/category-form'
import {
  DRAFT_NOT_FOUND,
  computePlaybookStatus,
  createPlaybook,
  updatePlaybook,
} from '@/lib/contribute/write'
import {
  NEW_TOOL_VALUE,
  mayUpsertToolReview,
  parseToolReviewForm,
  prepareNewTool,
  prepareToolReview,
} from '@/lib/contribute/tool-form'
import { submittedValues, type FormValues } from '@/lib/form-values'

export type ActionState = {
  error?: string
  fieldErrors?: Record<string, string>
  ok?: string
  /** The raw submission, echoed back so a failed action can re-populate the
   *  form. Never set on the success path — see `submittedValues`. */
  values?: FormValues
}

export async function submitPlaybook(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = submittedValues(formData)

  const parsed = parsePlaybookForm(formData)
  if (!parsed.ok) {
    return { error: 'Some fields need attention.', fieldErrors: parsed.errors, values }
  }

  let result: ActionState
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Your session expired. Sign in and try again.', values }

    const { data: profile } = await supabase
      .from('profiles')
      .select('org_id, full_name, email')
      .eq('id', user.id)
      .maybeSingle()
    if (!profile) return { error: 'Your session expired. Sign in and try again.', values }

    // Sign-up stores '' rather than null when the optional name field is
    // skipped, so fall back to email whenever the trimmed name is empty —
    // not merely when it is null — or the contribution renders as "Unknown".
    const trimmedName = (profile.full_name as string | null)?.trim()
    const displayName = trimmedName && trimmedName.length > 0 ? trimmedName : (profile.email as string)

    // A typed contribution publishes on submit, exactly as before. The status
    // is decided here and passed in; createPlaybook never derives it.
    const written = await createPlaybook(
      supabase,
      {
        profileId: user.id,
        orgId: profile.org_id as string,
        displayName,
        email: user.email ?? null,
      },
      parsed.value,
      'published',
    )
    if (!written.ok) return { error: written.error, values }

    // No `values` on the success path — the form is replaced by the success
    // banner, and echoing them back would pre-fill the next contribution.
    result = { ok: 'Thanks — your strategy is live in the library.' }
  } catch {
    return { error: 'Something went wrong saving your strategy. Try again.', values }
  }

  // Outside the try/catch on purpose: if revalidatePath throws, the save
  // already succeeded — reporting it as a failure here would send the user
  // to resubmit and create a duplicate.
  revalidatePath('/dashboard')
  revalidatePath('/hive')
  return result
}

/**
 * Finishes a saved draft through the same form and the same validation as a
 * fresh contribution (`parsePlaybookForm`), so a draft can never be
 * published in a shape a typed contribution could not reach.
 *
 * own_drafts_read, contribute_playbook_update, and the two child delete
 * policies (see 2026-08-06-ingest-drafts-rls.sql) are what make this
 * reachable at all under RLS — the request-scoped client can read, update,
 * and replace the children of a draft the caller created, and nothing else.
 * The explicit ownership check right after the read is defence in depth on
 * top of that, and it is also what lets this return a deliberate "not
 * found": a draft that does not exist and one that exists but is someone
 * else's, or is no longer needs_review, return the exact same error, so this
 * action never confirms which case it is.
 */
export async function updateDraftPlaybook(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = submittedValues(formData)

  const draftId = String(formData.get('draft_id') ?? '').trim()
  if (!draftId) return { error: DRAFT_NOT_FOUND, values }

  const parsed = parsePlaybookForm(formData)
  if (!parsed.ok) {
    return { error: 'Some fields need attention.', fieldErrors: parsed.errors, values }
  }

  let result: ActionState
  let publishedNow = false
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Your session expired. Sign in and try again.', values }

    const { data: profile } = await supabase
      .from('profiles')
      .select('org_id, full_name, email')
      .eq('id', user.id)
      .maybeSingle()
    if (!profile) return { error: 'Your session expired. Sign in and try again.', values }

    // Status is recomputed from what is on the form now, exactly as before —
    // a placeholder left in any free-text field, or a confidence
    // normalizeConfidence flags, keeps the draft in needs_review. Clearing
    // the markers is what publishes it. That decision is made HERE and passed
    // in: updatePlaybook never derives it, so the MCP update tool can stay
    // unable to publish. See computePlaybookStatus.
    const { status, normalized } = computePlaybookStatus(parsed.value)

    const trimmedName = (profile.full_name as string | null)?.trim()
    const displayName = trimmedName && trimmedName.length > 0 ? trimmedName : (profile.email as string)

    const written = await updatePlaybook(
      supabase,
      {
        profileId: user.id,
        orgId: profile.org_id as string,
        displayName,
        email: user.email ?? null,
      },
      draftId,
      normalized,
      status,
    )
    if (!written.ok) return { error: written.error, values }

    publishedNow = status === 'published'
    // No `values` on the success path — see submittedValues.
    result = publishedNow
      ? { ok: 'Thanks — your strategy is live in the library.' }
      : { ok: 'Saved. Clear the remaining markers to publish it.' }
  } catch {
    return { error: 'Something went wrong saving your changes. Try again.', values }
  }

  // Outside the try/catch on purpose, mirroring submitPlaybook: if
  // revalidatePath throws, the save already succeeded.
  revalidatePath('/contribute')
  if (publishedNow) {
    revalidatePath('/dashboard')
    revalidatePath('/hive')
  }
  return result
}

/**
 * Deletes a draft outright — an extraction that turned out to be wrong
 * should not be permanent. contribute_playbook_delete lets the caller delete
 * any in-app playbook they created (published or not), so the explicit
 * check right after the read — exists, still needs_review, created_by is the
 * caller — is defence in depth: it stops this action from also being usable
 * to delete a published playbook, and is what makes "not found" and "not
 * yours" indistinguishable from each other.
 */
export async function discardDraft(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const draftId = String(formData.get('draft_id') ?? '').trim()
  if (!draftId) return { error: DRAFT_NOT_FOUND }

  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Your session expired. Sign in and try again.' }

    const { data: draft } = await supabase
      .from('playbooks')
      .select('id, created_by, status')
      .eq('id', draftId)
      .maybeSingle()
    if (!draft || draft.status !== 'needs_review' || draft.created_by !== user.id) {
      return { error: DRAFT_NOT_FOUND }
    }

    // Verified rather than merely awaited, same reasoning as
    // deleteOrphanedPlaybook: a delete matching no row returns success with
    // zero rows affected, not an error, so a race with a second discard (or
    // anything else that beat this one to the row) must not be reported as
    // if it succeeded here too.
    const { data: removed, error } = await supabase
      .from('playbooks')
      .delete()
      .eq('id', draftId)
      .select('id')
    if (error || removed?.length !== 1) {
      return { error: 'Could not discard that draft. Try again.' }
    }
  } catch {
    return { error: 'Could not discard that draft. Try again.' }
  }

  revalidatePath('/contribute')
  return {}
}

export async function proposeCategory(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = submittedValues(formData)

  const parsed = parseCategoryForm(formData)
  if (!parsed.ok) {
    return { error: 'Some fields need attention.', fieldErrors: parsed.errors, values }
  }

  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Your session expired. Sign in and try again.', values }

    const proposal = prepareProposal(parsed.value, user.id)

    // Service client, deliberately. RLS on jtbd exposes a proposal only to the
    // person who filed it, so on the request client a second founder proposing
    // the same category sees no clash, hits the slug unique constraint, and
    // gets a generic error that retrying can never clear. Only slug, title, and
    // status are read, and only to choose which message to show.
    const { data: clash } = await createServiceClient()
      .from('jtbd').select('id, title, status').eq('slug', proposal.slug).maybeSingle()
    if (clash) {
      return clash.status === 'published'
        ? {
            error: `"${clash.title}" already exists. Contribute a strategy to it instead.`,
            values,
          }
        : { error: 'That category has already been proposed and is awaiting review.', values }
    }

    const { error } = await supabase.from('jtbd').insert(proposal)
    if (error) return { error: 'Something went wrong sending your proposal. Try again.', values }

    // No `values` on the success path — see `submittedValues`.
    return { ok: 'Proposed. It will appear in the library once it is approved.' }
  } catch {
    return { error: 'Something went wrong sending your proposal. Try again.', values }
  }
}

/**
 * Submits a review for a GTM tool, creating the tool first if the submitter
 * picked "add a tool that isn't listed" (`NEW_TOOL_VALUE`). Two people
 * separately adding the same tool are reconciled by `normalized_name`
 * (`unique not null` on `tools`) — the second reviewer attaches to the
 * first's row instead of creating a near-duplicate.
 *
 * `tool_reviews` carries `unique (tool_id, created_by)` — one review per
 * person per tool. A second submission for the same tool is treated as a
 * revision, not an error: it upserts on that same conflict target instead of
 * letting the resulting Postgres unique violation (23505) reach the founder
 * as raw or generic failure text. `contribute_tool_review_update` exists for
 * exactly this per its own comment in 2026-08-05-tool-reviews.sql, and the
 * same shape is already used for the bookmark toggle in
 * app/(app)/saved/actions.ts.
 */
export async function submitToolReview(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = submittedValues(formData)

  const parsed = parseToolReviewForm(formData)
  if (!parsed.ok) {
    return { error: 'Some fields need attention.', fieldErrors: parsed.errors, values }
  }

  let result: ActionState
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Your session expired. Sign in and try again.', values }

    const { data: profile } = await supabase
      .from('profiles')
      .select('full_name, email')
      .eq('id', user.id)
      .maybeSingle()
    if (!profile) return { error: 'Your session expired. Sign in and try again.', values }

    // Sign-up stores '' rather than null when the optional name field is
    // skipped, so fall back to email whenever the trimmed name is empty.
    const trimmedName = (profile.full_name as string | null)?.trim()
    const displayName = trimmedName && trimmedName.length > 0 ? trimmedName : (profile.email as string)
    // `user.email`, not `profile.email`: `profiles.email` is written once at
    // sign-up (app/(auth)/actions.ts) and nothing ever updates it, while
    // `user.email` is the live auth address. This feeds needsEmailBackfill,
    // which never overwrites an email once contributors.email is set — the
    // Hive directory's "reach out to them" link — so the stale column would
    // permanently publish an address someone changed away from. Matches
    // submitPlaybook and app/api/ingest/save/route.ts.
    const contributorId = await resolveContributorId(
      supabase,
      user.id,
      displayName,
      user.email ?? null,
    )

    let toolId: string
    let toolName: string
    let createdToolThisRequest = false

    if (parsed.value.tool_id === NEW_TOOL_VALUE) {
      const newTool = prepareNewTool(parsed.value, user.id)

      // Someone can type a name that's already in the directory instead of
      // finding it in the picker — attach the review to that existing
      // profile rather than creating a near-duplicate tool.
      const { data: existingTool } = await supabase
        .from('tools')
        .select('id, name')
        .eq('normalized_name', newTool.normalized_name)
        .maybeSingle()

      if (existingTool) {
        toolId = existingTool.id as string
        toolName = existingTool.name as string
      } else {
        const { data: inserted, error: insertErr } = await supabase
          .from('tools')
          .insert(newTool)
          .select('id')
          .single()
        if (insertErr || !inserted) {
          console.error('submitToolReview: tool insert failed', { error: insertErr })
          return { error: 'Could not save that tool. Try again.', values }
        }
        toolId = inserted.id as string
        toolName = newTool.name
        createdToolThisRequest = true
      }
    } else {
      const { data: existingTool } = await supabase
        .from('tools')
        .select('id, name')
        .eq('id', parsed.value.tool_id)
        .maybeSingle()
      if (!existingTool) return { error: 'That tool is no longer available. Pick another.', values }
      toolId = existingTool.id as string
      toolName = existingTool.name as string
    }

    // The upsert below replaces every column of an existing review,
    // including the prose fields — it must never run against a row the
    // founder never saw. `ToolReviewForm` proves it saw one by echoing that
    // review's id back as a hidden `review_id` field, emitted only when it
    // actually pre-filled from it (see the comment above `prefill` there).
    // Look the review up here rather than trust the client's `myReviews[]`
    // pre-fill decision — this is what closes the three routes that can
    // reach this action with a blank form despite a review already
    // existing: a typed tool name that normalizes onto one that already has
    // a review, a page whose pre-fill query failed and silently degraded to
    // "no reviews", and a tab left open since before the review existed.
    //
    // Fail closed on the lookup itself: supabase-js returns an `error`
    // rather than throwing, so a failed SELECT here would otherwise leave
    // `existingReviewRow` `null` — indistinguishable from "no review
    // exists" — and wave the destructive upsert through on nothing more
    // than a transient database error. Refusing here costs a retry; letting
    // it through on a lookup failure costs prose that can't be recovered.
    const { data: existingReviewRow, error: existingReviewErr } = await supabase
      .from('tool_reviews')
      .select('id')
      .eq('tool_id', toolId)
      .eq('created_by', user.id)
      .maybeSingle()
    if (existingReviewErr) {
      console.error('submitToolReview: existing-review lookup failed', {
        toolId,
        error: existingReviewErr,
      })
      return { error: 'Could not save your review. Try again.', values }
    }
    const submittedReviewId = String(formData.get('review_id') ?? '').trim()
    if (!mayUpsertToolReview((existingReviewRow?.id as string | undefined) ?? null, submittedReviewId)) {
      return {
        // Softer than naming "the list": if getToolOptions also failed, the
        // picker above offers only "add a tool that isn't listed" and there
        // is no list to point at. Reachable only in that double-degraded
        // state, so this is worded to stay true either way rather than
        // being engineered around.
        error: `You already reviewed ${toolName}. Select it above to edit that review instead of submitting a new one.`,
        values,
      }
    }

    const review = prepareToolReview(parsed.value, toolId, contributorId, user.id)
    // Safe to overwrite every column: the check just above already
    // guarantees this is either a fresh review (no existing row for this
    // tool_id/created_by) or a confirmed edit of the exact row it is about
    // to replace, never a blank form landing on someone else's — or the
    // caller's own unseen — prose.
    const { error: reviewErr } = await supabase
      .from('tool_reviews')
      .upsert(review, { onConflict: 'tool_id,created_by' })
    if (reviewErr) {
      console.error('submitToolReview: review upsert failed', {
        toolId,
        createdToolThisRequest,
        error: reviewErr,
      })
      // Roll back the tool only if this request is the one that created it —
      // an existing tool with a failed review attempt must not be deleted.
      if (createdToolThisRequest) {
        // Verified rather than merely awaited: under RLS a DELETE matching
        // no row the caller may delete returns success with zero rows
        // affected, not an error — see deleteOrphanedPlaybook above.
        const { data: removed, error: rollbackErr } = await supabase
          .from('tools')
          .delete()
          .eq('id', toolId)
          .select('id')
        if (removed?.length === 1) {
          return {
            error: 'Something went wrong saving your review. Nothing was saved — try again.',
            values,
          }
        }
        // `removed` came back empty either because RLS matched no row (a
        // genuinely absent row and a policy rejection look identical there)
        // or because the delete itself errored — capture rollbackErr too, or
        // the two are indistinguishable from this log line alone.
        console.error('submitToolReview: rollback did not remove the orphaned tool', {
          toolId,
          error: rollbackErr,
        })
      }
      return { error: 'Could not save your review. Try again.', values }
    }

    // No `values` on the success path — see `submittedValues`.
    result = { ok: 'Thanks — your review is live in the tool directory.' }
  } catch {
    return { error: 'Something went wrong saving your review. Try again.', values }
  }

  // 'layout' revalidates '/tools' and everything nested under it, the same
  // trick toggleSavedPlaybook uses for '/saved'. '/tools' (Task 5) is what
  // reads the tool directory this review just changed, and the 'layout'
  // scope also reaches app/(app)/layout.tsx, which is what re-derives the
  // sidebar's per-category tool counts via getShellNav → getToolCategoryCounts.
  revalidatePath('/tools', 'layout')
  // The page hosting this form is not under '/tools', so the revalidation
  // above does not refresh it — without this, `myReviews` there stays stale
  // until something else refreshes it, and an immediate second submission
  // finds no pre-fill, emits no hidden review id, and is refused by the
  // server guard in submitToolReview above.
  revalidatePath('/contribute/tools')
  return result
}

/**
 * Removes the caller's own tool review.
 *
 * Until 2026-08-10 `tool_reviews` had no delete policy at all, so a review
 * could only be edited into something meaningless, never retracted.
 *
 * The Delete button only renders on your own review, but that is cosmetic —
 * the guarantee is `contribute_tool_review_delete` plus the explicit
 * `created_by` filter below plus the row check. A guard that lives only in a
 * component covers only the routes through that component.
 */
export async function deleteToolReview(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const reviewId = String(formData.get('review_id') ?? '').trim()
  if (!reviewId) return { error: 'Could not find that review.' }

  let result: ActionState
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Your session expired. Sign in and try again.' }

    // `.select('id')` and a length check, not just an error check: under RLS a
    // DELETE matching no permitted row is a *success* with zero rows affected.
    // Without this, deleting someone else's review would report success and
    // the card would re-render with it still there.
    //
    // The created_by filter duplicates the policy on purpose — the same
    // defence in depth updateDraftPlaybook applies, and it is what makes "not
    // yours" and "no longer there" return the one message rather than
    // confirming which.
    const { data, error } = await supabase
      .from('tool_reviews')
      .delete()
      .eq('id', reviewId)
      .eq('created_by', user.id)
      .select('id')
    if (error) return { error: 'Could not delete your review. Try again.' }
    if (!data || data.length === 0) return { error: 'Could not find that review.' }

    result = { ok: 'Your review has been removed.' }
  } catch {
    return { error: 'Something went wrong removing your review. Try again.' }
  }

  // Same two paths submitToolReview revalidates, for the same reasons: the
  // 'layout' scope re-derives the sidebar's per-category counts, and
  // '/contribute/tools' is not under '/tools' so it needs naming separately —
  // its `myReviews` prop is what decides whether the form pre-fills, and a
  // stale one there would offer to edit a review that no longer exists.
  revalidatePath('/tools', 'layout')
  revalidatePath('/contribute/tools')
  return result
}
