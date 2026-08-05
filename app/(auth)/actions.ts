'use server'

import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { generateInviteCode } from '@/lib/invite-code'
import { slugify } from '@/lib/import/normalize'
import { submittedValues, type FormValues } from '@/lib/form-values'

export type AuthState = { error: string; values?: FormValues } | null

export async function signIn(_prevState: AuthState, formData: FormData): Promise<AuthState> {
  const supabase = await createServerClient()
  const { error } = await supabase.auth.signInWithPassword({
    email: String(formData.get('email')),
    password: String(formData.get('password')),
  })
  // The password is never echoed back — submittedValues drops it.
  if (error) return { error: error.message, values: submittedValues(formData) }
  redirect('/dashboard')
}

export async function signUp(_prevState: AuthState, formData: FormData): Promise<AuthState> {
  const values = submittedValues(formData)
  const email = String(formData.get('email'))
  const password = String(formData.get('password'))
  const fullName = String(formData.get('full_name') ?? '')
  const companyName = String(formData.get('company_name') ?? '').trim()
  const inviteCode = String(formData.get('invite_code') ?? '').trim().toUpperCase()

  if (!companyName && !inviteCode) {
    return { error: 'Enter a company name to create a workspace, or an invite code to join one.', values }
  }

  // Bootstrap runs on the service client by necessity: RLS on orgs and
  // profiles keys off current_org_id(), which reads the profiles row that
  // does not exist yet. Looking up an invite code through the anon client
  // would also require a permissive orgs SELECT policy, which would expose
  // every tenant's ICP and positioning to every signed-up user.
  const admin = createServiceClient()

  // Resolve the invite code BEFORE creating the auth user (auth.signUp
  // establishes a session), so an invalid code fails with no account
  // created at all — never a signed-in user with nowhere to land.
  let inviteOrgId: string | null = null
  if (inviteCode) {
    const { data: org, error: findErr } = await admin
      .from('orgs')
      .select('id')
      .eq('invite_code', inviteCode)
      .maybeSingle()
    if (findErr || !org) return { error: 'That invite code does not match a workspace.', values }
    inviteOrgId = org.id as string
  }

  const supabase = await createServerClient()
  const { data, error } = await supabase.auth.signUp({ email, password })
  if (error) return { error: error.message, values }
  const userId = data.user?.id
  if (!userId) return { error: 'Sign-up did not return a user.', values }

  // Everything below this point must leave no partial state: if org
  // creation or the profile insert fails, delete the just-created auth
  // user so no session survives without a profiles row.
  let orgId: string

  if (inviteOrgId) {
    orgId = inviteOrgId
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
    if (createErr || !org) {
      await admin.auth.admin.deleteUser(userId)
      return { error: 'Could not create your workspace. Try again.', values }
    }
    orgId = org.id as string
  }

  const { error: profileErr } = await admin
    .from('profiles')
    .insert({ id: userId, org_id: orgId, email, full_name: fullName })
  if (profileErr) {
    await admin.auth.admin.deleteUser(userId)
    return { error: 'Could not finish setting up your account. Try again.', values }
  }

  redirect(inviteCode ? '/dashboard' : '/onboarding')
}

export async function signOut() {
  const supabase = await createServerClient()
  await supabase.auth.signOut()
  redirect('/sign-in')
}
