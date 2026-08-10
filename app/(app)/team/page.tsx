import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { CompanySettingsForm } from '@/components/CompanySettingsForm'
import { CompanyContextSection } from '@/components/CompanyContextSection'
import { InviteCodeBox } from '@/components/InviteCodeBox'
import type { Org } from '@/lib/types'

type TeamMember = { id: string; full_name: string | null; email: string }

export default async function TeamPage() {
  const supabase = await createServerClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data: profile } = await supabase
    .from('profiles')
    .select('org_id')
    .eq('id', user.id)
    .maybeSingle()
  if (!profile) redirect('/sign-in')

  const { data: org, error: orgError } = await supabase
    .from('orgs')
    .select('*')
    .eq('id', profile.org_id)
    .maybeSingle<Org>()

  // RLS scopes this to the caller's own org — every teammate sees the same list.
  const { data: members } = await supabase
    .from('profiles')
    .select('id, full_name, email')
    .eq('org_id', profile.org_id)
    .order('created_at', { ascending: true })

  if (orgError || !org) {
    return (
      <main className="mx-auto max-w-2xl p-8">
        <p className="text-[var(--ink-muted)]">Could not load your team right now.</p>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-2xl p-8">
      <h1 className="text-5xl font-semibold">Team</h1>
      <p className="mt-3 text-[var(--ink-muted)]">
        Everyone at {org.name} shares this workspace. No admin role yet — any teammate can invite
        someone new, or update the company profile and context below.
      </p>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Members</h2>
        <ul className="mt-3 flex flex-col gap-1">
          {(members as TeamMember[] | null ?? []).map((m) => (
            <li
              key={m.id}
              className="flex items-center justify-between rounded-lg border border-[var(--border)] p-3"
            >
              <span>{m.full_name?.trim() || m.email}</span>
              {m.id === user.id && (
                <span className="font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
                  You
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-10">
        <InviteCodeBox code={org.invite_code} />
        <p className="mt-2 text-sm text-[var(--ink-muted)]">
          Share this code with a co-founder or teammate — they enter it instead of a company name
          when they sign up, and land in this same workspace.
        </p>
      </div>

      <section className="mt-10">
        <h2 className="text-lg font-semibold">Company profile</h2>
        <CompanySettingsForm org={org} />
      </section>

      <CompanyContextSection orgId={profile.org_id as string} />
    </main>
  )
}
