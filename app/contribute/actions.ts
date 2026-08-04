'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'
import { normalizeName } from '@/lib/import/normalize'
import { parsePlaybookForm, preparePlaybook } from '@/lib/contribute/playbook-form'
import { parseCategoryForm, prepareProposal } from '@/lib/contribute/category-form'

export type ActionState = { error?: string; fieldErrors?: Record<string, string>; ok?: string }

/**
 * Resolve — or create — the contributors row for the signed-in user, so an
 * in-app contribution shows a real name in the library and the hive directory
 * exactly like an imported one.
 */
async function resolveContributorId(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  displayName: string,
): Promise<string | null> {
  const normalized = normalizeName(displayName)
  if (!normalized) return null

  const { data: existing } = await supabase
    .from('contributors')
    .select('id')
    .eq('normalized_name', normalized)
    .maybeSingle()
  if (existing) return existing.id as string

  const { data: created, error } = await supabase
    .from('contributors')
    .insert({ name: displayName.trim(), normalized_name: normalized })
    .select('id')
    .single()
  if (error || !created) return null
  return created.id as string
}

export async function submitPlaybook(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = parsePlaybookForm(formData)
  if (!parsed.ok) {
    return { error: 'Some fields need attention.', fieldErrors: parsed.errors }
  }

  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Your session expired. Sign in and try again.' }

    const { data: profile } = await supabase
      .from('profiles')
      .select('org_id, full_name, email')
      .eq('id', user.id)
      .maybeSingle()
    if (!profile) return { error: 'Your session expired. Sign in and try again.' }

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

    const displayName = (profile.full_name as string | null) ?? (profile.email as string)
    const contributorId = await resolveContributorId(supabase, displayName)

    // The category must exist AND be published — a proposal is not a valid home.
    const { data: jtbd } = await supabase
      .from('jtbd')
      .select('id')
      .eq('id', parsed.value.jtbd_id)
      .eq('status', 'published')
      .maybeSingle()
    if (!jtbd) return { error: 'That category is no longer available. Pick another.' }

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
      return { error: insertErr?.message ?? 'Could not save your playbook.' }
    }
    const playbookId = inserted.id as string

    if (prepared.motions.length) {
      const { error } = await supabase
        .from('playbook_motions')
        .insert(prepared.motions.map((m) => ({ playbook_id: playbookId, motion_slug: m })))
      if (error) return { error: `Playbook saved, but motions failed: ${error.message}` }
    }

    if (prepared.assets.length) {
      const { error } = await supabase
        .from('assets')
        .insert(prepared.assets.map((a) => ({ playbook_id: playbookId, ...a })))
      if (error) return { error: `Playbook saved, but assets failed: ${error.message}` }
    }

    revalidatePath('/dashboard')
    revalidatePath('/hive')
    return { ok: 'Thanks — your playbook is live in the library.' }
  } catch {
    return { error: 'Something went wrong saving your playbook. Try again.' }
  }
}

export async function proposeCategory(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = parseCategoryForm(formData)
  if (!parsed.ok) {
    return { error: 'Some fields need attention.', fieldErrors: parsed.errors }
  }

  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Your session expired. Sign in and try again.' }

    const proposal = prepareProposal(parsed.value, user.id)

    const { data: clash } = await supabase
      .from('jtbd').select('id, title, status').eq('slug', proposal.slug).maybeSingle()
    if (clash) {
      return clash.status === 'published'
        ? { error: `"${clash.title}" already exists. Contribute a playbook to it instead.` }
        : { error: 'That category has already been proposed and is awaiting review.' }
    }

    const { error } = await supabase.from('jtbd').insert(proposal)
    if (error) return { error: error.message }

    return { ok: 'Proposed. It will appear in the library once it is approved.' }
  } catch {
    return { error: 'Something went wrong sending your proposal. Try again.' }
  }
}
