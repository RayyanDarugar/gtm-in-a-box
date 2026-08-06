'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'
import { parseCompanySettings } from '@/lib/org-profile'
import { submittedValues, type FormValues } from '@/lib/form-values'

export type CompanySettingsState = { error?: string; ok?: string; values?: FormValues } | null

/**
 * Any signed-in member of the org can call this — there is no admin role yet
 * (see `own_org_update` in schema.sql, which is not gated on the caller).
 * Small lean teams share one workspace profile; whoever notices it is stale
 * fixes it.
 */
export async function updateCompany(
  _prev: CompanySettingsState,
  formData: FormData,
): Promise<CompanySettingsState> {
  const values = submittedValues(formData)
  const parsed = parseCompanySettings(formData)

  if (!parsed.name) {
    return { error: 'Give your company a name.', values }
  }

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Your session expired. Sign in and try again.', values }

  const { data: profile } = await supabase
    .from('profiles')
    .select('org_id')
    .eq('id', user.id)
    .maybeSingle()
  if (!profile) return { error: 'Your session expired. Sign in and try again.', values }

  const { error } = await supabase
    .from('orgs')
    .update(parsed)
    .eq('id', profile.org_id)
  // A raw Postgres message means nothing to a founder and can name internals.
  if (error) return { error: 'Could not save your changes. Try again.', values }

  revalidatePath('/team')
  // The sidebar shows the workspace name outside of /team itself.
  revalidatePath('/', 'layout')
  return { ok: 'Saved.' }
}
