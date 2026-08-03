'use server'

import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { generateInviteCode } from '@/lib/invite-code'
import { slugify } from '@/lib/import/normalize'

export async function signIn(formData: FormData) {
  const supabase = await createServerClient()
  const { error } = await supabase.auth.signInWithPassword({
    email: String(formData.get('email')),
    password: String(formData.get('password')),
  })
  if (error) return { error: error.message }
  redirect('/dashboard')
}

export async function signUp(formData: FormData) {
  const email = String(formData.get('email'))
  const password = String(formData.get('password'))
  const fullName = String(formData.get('full_name') ?? '')
  const companyName = String(formData.get('company_name') ?? '').trim()
  const inviteCode = String(formData.get('invite_code') ?? '').trim().toUpperCase()

  if (!companyName && !inviteCode) {
    return { error: 'Enter a company name to create a workspace, or an invite code to join one.' }
  }

  const supabase = await createServerClient()
  const { data, error } = await supabase.auth.signUp({ email, password })
  if (error) { console.error('DEBUG signUp auth error', error); return { error: error.message } }
  const userId = data.user?.id
  if (!userId) { console.error('DEBUG signUp no userId', data); return { error: 'Sign-up did not return a user.' } }

  // Bootstrap runs on the service client by necessity: RLS on orgs and
  // profiles keys off current_org_id(), which reads the profiles row that
  // does not exist yet. Looking up an invite code through the anon client
  // would also require a permissive orgs SELECT policy, which would expose
  // every tenant's ICP and positioning to every signed-up user.
  const admin = createServiceClient()
  let orgId: string

  if (inviteCode) {
    const { data: org, error: findErr } = await admin
      .from('orgs')
      .select('id')
      .eq('invite_code', inviteCode)
      .maybeSingle()
    if (findErr || !org) return { error: 'That invite code does not match a workspace.' }
    orgId = org.id as string
  } else {
    const { data: org, error: createErr } = await admin
      .from('orgs')
      .insert({
        name: companyName,
        slug: `${slugify(companyName)}-${generateInviteCode(4).toLowerCase()}`,
        invite_code: generateInviteCode(),
      })
      .select('id')
      .single()
    if (createErr || !org) { console.error('DEBUG signUp org create error', createErr); return { error: createErr?.message ?? 'Could not create workspace.' } }
    orgId = org.id as string
  }

  const { error: profileErr } = await admin
    .from('profiles')
    .insert({ id: userId, org_id: orgId, email, full_name: fullName })
  if (profileErr) { console.error('DEBUG signUp profile error', profileErr); return { error: profileErr.message } }

  redirect(inviteCode ? '/dashboard' : '/onboarding')
}

export async function signOut() {
  const supabase = await createServerClient()
  await supabase.auth.signOut()
  redirect('/sign-in')
}
