'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { deleteOrphanedPlaybook, resolveContributorId } from '@/lib/contribute/contributor'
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
      if (error) {
        return { error: (await deleteOrphanedPlaybook(supabase, playbookId)).error, values }
      }
    }

    if (prepared.assets.length) {
      const { error } = await supabase
        .from('assets')
        .insert(prepared.assets.map((a) => ({ playbook_id: playbookId, ...a })))
      if (error) {
        return { error: (await deleteOrphanedPlaybook(supabase, playbookId)).error, values }
      }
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
