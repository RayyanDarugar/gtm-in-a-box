'use server'

import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { parseOnboarding } from '@/lib/org-profile'

export async function saveOnboarding(
  _prevState: { error: string } | null,
  formData: FormData,
) {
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
  if (error) return { error: error.message }

  redirect('/dashboard')
}
