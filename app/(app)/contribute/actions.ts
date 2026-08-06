'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { normalizeName } from '@/lib/import/normalize'
import { needsEmailBackfill } from '@/lib/contribute/contributor'
import { parsePlaybookForm, preparePlaybook } from '@/lib/contribute/playbook-form'
import { parseCategoryForm, prepareProposal } from '@/lib/contribute/category-form'
import { submittedValues, type FormValues } from '@/lib/form-values'

export type ActionState = {
  error?: string
  fieldErrors?: Record<string, string>
  ok?: string
  /** The raw submission, echoed back so a failed action can re-populate the
   *  form. Never set on the success path — see `submittedValues`. */
  values?: FormValues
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
 */
export async function resolveContributorId(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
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

/**
 * Delete a playbook whose motions or assets insert failed. Under RLS, a
 * DELETE that matches no row the caller is permitted to delete returns
 * success with zero rows affected — it does not error — so the result must
 * be inspected, not just awaited, or a failed rollback is indistinguishable
 * from a successful one and the orphan sits published in the library while
 * the user is told nothing was saved.
 */
async function deleteOrphanedPlaybook(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  playbookId: string,
): Promise<ActionState> {
  const { data: removed } = await supabase
    .from('playbooks')
    .delete()
    .eq('id', playbookId)
    .select('id')
  if (removed?.length === 1) {
    return { error: 'Something went wrong saving your playbook. Nothing was saved — try again.' }
  }
  return {
    error:
      'Something went wrong finishing your playbook. It was created but may be incomplete — contact the workspace owner.',
  }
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

    const { data: org } = await supabase
      .from('orgs').select('slug').eq('id', profile.org_id).maybeSingle()

    // company_slug is a foreign key into the imported companies directory —
    // a founder's own org slug is provisioned independently at sign-up and
    // essentially never matches a row there. Forcing it in would violate the
    // FK for every real contribution, so only set it when a match genuinely
    // exists.
    let companySlug: string | null = null
    if (org?.slug) {
      const { data: company } = await supabase
        .from('companies')
        .select('slug')
        .eq('slug', org.slug)
        .maybeSingle()
      companySlug = (company?.slug as string | undefined) ?? null
    }

    // Sign-up stores '' rather than null when the optional name field is
    // skipped, so fall back to email whenever the trimmed name is empty —
    // not merely when it is null — or the contribution renders as "Unknown".
    const trimmedName = (profile.full_name as string | null)?.trim()
    const displayName = trimmedName && trimmedName.length > 0 ? trimmedName : (profile.email as string)
    const contributorId = await resolveContributorId(supabase, user.id, displayName, user.email ?? null)

    // The category must exist AND be published — a proposal is not a valid home.
    const { data: jtbd } = await supabase
      .from('jtbd')
      .select('id')
      .eq('id', parsed.value.jtbd_id)
      .eq('status', 'published')
      .maybeSingle()
    if (!jtbd) return { error: 'That category is no longer available. Pick another.', values }

    const prepared = preparePlaybook(
      parsed.value,
      jtbd.id as string,
      contributorId,
      companySlug,
      user.id,
    )

    const { data: inserted, error: insertErr } = await supabase
      .from('playbooks')
      .insert(prepared.row)
      .select('id')
      .single()
    if (insertErr || !inserted) {
      return { error: 'Could not save your playbook. Try again.', values }
    }
    const playbookId = inserted.id as string

    // The playbook, its motions, and its assets are three separate inserts.
    // The playbook is published and visible the moment it lands, and there
    // is no UPDATE/DELETE-by-owner UI path to repair it — so if either child
    // insert fails, delete the parent (children cascade) rather than leave a
    // half-written row a user could only duplicate by retrying.
    if (prepared.motions.length) {
      const { error } = await supabase
        .from('playbook_motions')
        .insert(prepared.motions.map((m) => ({ playbook_id: playbookId, motion_slug: m })))
      if (error) return { ...(await deleteOrphanedPlaybook(supabase, playbookId)), values }
    }

    if (prepared.assets.length) {
      const { error } = await supabase
        .from('assets')
        .insert(prepared.assets.map((a) => ({ playbook_id: playbookId, ...a })))
      if (error) return { ...(await deleteOrphanedPlaybook(supabase, playbookId)), values }
    }

    // No `values` on the success path — the form is replaced by the success
    // banner, and echoing them back would pre-fill the next contribution.
    result = { ok: 'Thanks — your playbook is live in the library.' }
  } catch {
    return { error: 'Something went wrong saving your playbook. Try again.', values }
  }

  // Outside the try/catch on purpose: if revalidatePath throws, the save
  // already succeeded — reporting it as a failure here would send the user
  // to resubmit and create a duplicate.
  revalidatePath('/dashboard')
  revalidatePath('/hive')
  return result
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
            error: `"${clash.title}" already exists. Contribute a playbook to it instead.`,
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
