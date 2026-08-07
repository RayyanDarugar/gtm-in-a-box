import type { SupabaseClient } from '@supabase/supabase-js'
import { preparePlaybook, type PlaybookFormInput } from './playbook-form'
import { deleteOrphanedPlaybook, resolveContributorId } from './contributor'
import { hasPlaceholder, normalizeConfidence } from '@/lib/import/normalize'
import type { PlaybookStatus } from '@/lib/types'

/**
 * The shared playbook write path, called by both the contribute server action
 * and the MCP tools.
 *
 * Deliberately NOT a `'use server'` module: every export of one is a public,
 * directly-callable endpoint, and these take a caller-supplied identity.
 *
 * Deliberately free of `next/cache`: `revalidatePath` belongs to each caller,
 * so this stays usable outside a Next request context.
 */

/** Same generic message for "no such draft", "not yours", and "no longer a
 *  draft" — so no caller ever confirms which case it is. */
export const DRAFT_NOT_FOUND = 'Could not find that draft.'

/** `profileId` is also the auth user id — profiles.id references
 *  auth.users(id) — so it is what preparePlaybook receives as `createdBy`. */
export type WriteIdentity = {
  profileId: string
  orgId: string
  displayName: string
  email: string | null
}

export type WriteResult =
  | { ok: true; playbookId: string }
  | { ok: false; error: string }

/**
 * Decides whether a submission is publishable, and normalizes its confidence.
 *
 * Pure, and exported separately on purpose. Callers apply the result; the
 * write functions below never derive status for themselves. That matters
 * because the MCP update tool is ungated while the publish tool is not — if
 * status were computed inside `updatePlaybook`, an agent could publish into
 * the shared library by clearing markers and never touching the gated tool,
 * and the confirm gate would be decorative.
 *
 * Being pure also finally makes the marker sweep testable: it lived inside a
 * server action, which this project's vitest setup cannot reach.
 */
export function computePlaybookStatus(input: PlaybookFormInput): {
  status: PlaybookStatus
  /** `input` with its confidence normalized — pass this on, not the original. */
  normalized: PlaybookFormInput
} {
  // The <select> submits the Confidence enum's own key ("validated_once"), but
  // normalizeConfidence was written to parse prose — a spreadsheet cell or an
  // LLM's free-text answer — and only recognizes the space-separated phrasing
  // ("validated once"). Swap the underscore for a space first, so a real pick
  // round-trips through exactly as candidateToRow's does rather than reading
  // as unrecognized text.
  const confidenceText = input.confidence ? input.confidence.replace(/_/g, ' ') : null
  const confidence = normalizeConfidence(confidenceText)

  // The same fourteen values candidateToRow checks for a fresh extraction,
  // assets_raw included: the draft page rejoins a draft's saved asset rows
  // back into that same textarea, so a marker sitting in an asset's label
  // round-trips onto the form and is exactly as editable, and exactly as
  // publish-blocking, as one in any other field. Dropping it here once let a
  // draft publish with a literal "[NEED …]" string as a real, rendered asset.
  const freeText = [
    input.one_sentence,
    input.what_we_tried,
    input.use_when,
    input.do_not_use_when,
    input.desired_outcome,
    input.progress_signals,
    input.inputs_required,
    input.outputs_produced,
    input.what_worked,
    input.what_did_not_work,
    input.evidence,
    input.customization,
    input.open_questions,
    input.assets_raw,
  ]

  // Unlike ingestion, confidenceMissing is NOT consulted — a blank confidence
  // is not itself disqualifying. The extraction prompt requires the model to
  // always write a marker into that field, so an empty one there means the
  // model skipped the rule; a founder leaving the dropdown on "Not sure yet"
  // is a legible, deliberate state instead.
  const needsReview = confidence.needsReview || hasPlaceholder(freeText)
  return {
    status: needsReview ? 'needs_review' : 'published',
    normalized: { ...input, confidence: confidence.value },
  }
}

/**
 * Inserts a new playbook, its motions and its assets.
 *
 * `status` is applied as given and never derived here — see
 * `computePlaybookStatus`.
 */
export async function createPlaybook(
  db: SupabaseClient,
  identity: WriteIdentity,
  input: PlaybookFormInput,
  status: PlaybookStatus,
): Promise<WriteResult> {
  const { data: org } = await db
    .from('orgs').select('slug').eq('id', identity.orgId).maybeSingle()

  // company_slug is a foreign key into the imported companies directory — a
  // founder's own org slug is provisioned independently at sign-up and
  // essentially never matches a row there. Forcing it in would violate the FK
  // for every real contribution, so only set it when a match genuinely exists.
  let companySlug: string | null = null
  if (org?.slug) {
    const { data: company } = await db
      .from('companies').select('slug').eq('slug', org.slug).maybeSingle()
    companySlug = (company?.slug as string | undefined) ?? null
  }

  const contributorId = await resolveContributorId(
    db,
    identity.profileId,
    identity.displayName,
    identity.email,
  )

  // The category must exist AND be published — a proposal is not a valid home.
  const { data: jtbd } = await db
    .from('jtbd')
    .select('id')
    .eq('id', input.jtbd_id)
    .eq('status', 'published')
    .maybeSingle()
  if (!jtbd) return { ok: false, error: 'That category is no longer available. Pick another.' }

  const prepared = preparePlaybook(
    input,
    jtbd.id as string,
    contributorId,
    companySlug,
    identity.profileId,
    status,
  )

  const { data: inserted, error: insertErr } = await db
    .from('playbooks')
    .insert(prepared.row)
    .select('id')
    .single()
  if (insertErr || !inserted) {
    return { ok: false, error: 'Could not save your playbook. Try again.' }
  }
  const playbookId = inserted.id as string

  // The playbook, its motions, and its assets are three separate inserts. If
  // either child insert fails, delete the parent (children cascade) rather
  // than leave a half-written row a user could only duplicate by retrying.
  if (prepared.motions.length) {
    const { error } = await db
      .from('playbook_motions')
      .insert(prepared.motions.map((m) => ({ playbook_id: playbookId, motion_slug: m })))
    if (error) {
      return { ok: false, error: (await deleteOrphanedPlaybook(db, playbookId)).error }
    }
  }

  if (prepared.assets.length) {
    const { error } = await db
      .from('assets')
      .insert(prepared.assets.map((a) => ({ playbook_id: playbookId, ...a })))
    if (error) {
      return { ok: false, error: (await deleteOrphanedPlaybook(db, playbookId)).error }
    }
  }

  return { ok: true, playbookId }
}

/**
 * Rewrites an existing draft and its children.
 *
 * `status` is applied as given and never derived here — see
 * `computePlaybookStatus`.
 */
export async function updatePlaybook(
  db: SupabaseClient,
  identity: WriteIdentity,
  draftId: string,
  input: PlaybookFormInput,
  status: PlaybookStatus,
): Promise<WriteResult> {
  const { data: draft } = await db
    .from('playbooks')
    .select('id, created_by, status, contributor_id, company_slug')
    .eq('id', draftId)
    .maybeSingle()
  // Exists, still a draft, and belongs to the caller. On the web this is
  // defence in depth on top of RLS; on the MCP path, where the service client
  // applies no policy, it is the only ownership check there is.
  if (!draft || draft.status !== 'needs_review' || draft.created_by !== identity.profileId) {
    return { ok: false, error: DRAFT_NOT_FOUND }
  }

  // The category must exist AND be published — mirrors createPlaybook.
  const { data: jtbd } = await db
    .from('jtbd')
    .select('id')
    .eq('id', input.jtbd_id)
    .eq('status', 'published')
    .maybeSingle()
  if (!jtbd) return { ok: false, error: 'That category is no longer available. Pick another.' }

  const prepared = preparePlaybook(
    input,
    jtbd.id as string,
    draft.contributor_id as string | null,
    draft.company_slug as string | null,
    identity.profileId,
    status,
  )

  // `.select('id')` plus a length check, not just an `error` check: a
  // statement matching zero rows is a *success* with zero rows affected, not
  // an error. Concretely — a draft open in two tabs, discarded in one, then
  // saved in the other: the ownership read above already returned a row, but
  // by the time this UPDATE runs the row is gone, `updateErr` is still null,
  // and without this check the caller would report success about a row that
  // no longer exists.
  const { data: updated, error: updateErr } = await db
    .from('playbooks')
    .update({ ...prepared.row, updated_at: new Date().toISOString() })
    .eq('id', draftId)
    .select('id')
  if (updateErr) return { ok: false, error: 'Could not save your changes. Try again.' }
  if (updated?.length !== 1) return { ok: false, error: DRAFT_NOT_FOUND }

  // Replace children outright rather than diff them — delete then reinsert,
  // same as the sheet importer, so the stored set always matches exactly what
  // was just submitted. `.select('id')` here too, but unlike the update above
  // an empty result is not suspicious: a draft with no motions or no assets is
  // common and legitimate, so there is no fixed count to assert against.
  const { error: dmErr } = await db
    .from('playbook_motions').delete().eq('playbook_id', draftId).select('id')
  const { error: daErr } = await db
    .from('assets').delete().eq('playbook_id', draftId).select('id')
  if (dmErr || daErr) {
    return {
      ok: false,
      error: 'Your changes were saved, but the motions and assets could not be refreshed. Try again.',
    }
  }

  if (prepared.motions.length) {
    const { error } = await db
      .from('playbook_motions')
      .insert(prepared.motions.map((m) => ({ playbook_id: draftId, motion_slug: m })))
    if (error) {
      return {
        ok: false,
        error: 'Your changes were saved, but the motions could not be refreshed. Try again.',
      }
    }
  }

  if (prepared.assets.length) {
    const { error } = await db
      .from('assets')
      .insert(prepared.assets.map((a) => ({ playbook_id: draftId, ...a })))
    if (error) {
      return {
        ok: false,
        error: 'Your changes were saved, but the assets could not be refreshed. Try again.',
      }
    }
  }

  return { ok: true, playbookId: draftId }
}
