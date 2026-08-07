import { redirect } from 'next/navigation'
import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { ConnectClaudeBox, type ApiTokenRow } from '@/components/ConnectClaudeBox'

export default async function AccountPage() {
  const supabase = await createServerClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, email, org_id')
    .eq('id', user.id)
    .maybeSingle()
  if (!profile) redirect('/sign-in')

  const { data: org } = await supabase
    .from('orgs')
    .select('name')
    .eq('id', profile.org_id)
    .maybeSingle()

  // RLS scopes this to the caller's own rows — own_api_tokens on api_tokens.
  // Never selects token_hash: there is nothing useful to show and no reason to
  // put it in a rendered page.
  const { data: tokens } = await supabase
    .from('api_tokens')
    .select('id, label, created_at, last_used_at')
    .order('created_at', { ascending: false })

  const name = (profile.full_name as string | null)?.trim()

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-8 p-8">
      <header>
        <h1 className="text-2xl font-semibold">Your account</h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          {name && name.length > 0 ? name : (profile.email as string)} ·{' '}
          {(org?.name as string | undefined) ?? 'your workspace'}
        </p>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">{profile.email as string}</p>
      </header>

      <ConnectClaudeBox
        tokens={(tokens ?? []) as ApiTokenRow[]}
        siteUrl={process.env.NEXT_PUBLIC_SITE_URL ?? ''}
      />

      <footer className="text-sm text-[var(--ink-muted)]">
        Managing your company and teammates lives on{' '}
        <Link href="/team" className="underline">
          your team page
        </Link>
        .
      </footer>
    </main>
  )
}
