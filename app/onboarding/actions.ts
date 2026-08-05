'use server'

import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { parseOnboarding } from '@/lib/org-profile'
import { submittedValues, type FormValues } from '@/lib/form-values'

export type OnboardingState = { error: string; values?: FormValues } | null

export async function saveOnboarding(
  _prevState: OnboardingState,
  formData: FormData,
): Promise<OnboardingState> {
  // Echoed back on every failure return so the three free-text answers survive
  // an error — see lib/form-values.ts. Never on success: that path redirects.
  const values = submittedValues(formData)

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data: profile } = await supabase
    .from('profiles')
    .select('org_id')
    .eq('id', user.id)
    .single()
  if (!profile) redirect('/sign-in')

  const { error } = await supabase
    .from('orgs')
    .update(parseOnboarding(formData))
    .eq('id', profile.org_id)
  // A raw Postgres message means nothing to a founder and can name internals.
  if (error) return { error: 'Could not save your details. Try again.', values }

  redirect('/dashboard')
}
