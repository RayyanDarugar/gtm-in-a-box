import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { getShellNav, type ShellNav } from '@/lib/retrieval/shell'
import { isAdmin } from '@/lib/contribute/admin'
import { Sidebar } from '@/components/Sidebar'
import { ChatDrawer } from '@/components/ChatDrawer'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createServerClient()

  // Outside any try/catch: redirect() throws NEXT_REDIRECT to do its work, and
  // catching that would swallow the redirect and render a signed-out shell.
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  // A query error is a transient database blip, not a missing account — the
  // user still has a perfectly good session, so degrade the shell rather
  // than signing them out. Only a genuine "no such profile" (no error, no
  // row) means the account itself is gone.
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('full_name, email, org_id')
    .eq('id', user.id)
    .maybeSingle()
  if (!profile && !profileError) redirect('/sign-in')

  const admin = profile ? isAdmin(profile.email as string) : false

  const { data: org } = profile
    ? await supabase.from('orgs').select('name').eq('id', profile.org_id).maybeSingle()
    : { data: null }

  // A failing sidebar query must not take down the page inside it.
  let nav: ShellNav = {
    bands: [],
    chats: [],
    projects: [],
    pendingProposals: 0,
    savedPlaybookCount: 0,
    toolCategories: [],
  }
  try {
    nav = await getShellNav(supabase, { admin })
  } catch {
    // Reduced sidebar: links still work, counts and recent chats are absent.
  }

  const name = profile
    ? ((profile.full_name as string | null)?.trim() || (profile.email as string))
    : (user.email ?? 'Your account')
  const workspace = (org?.name as string | undefined) ?? 'Your workspace'

  return (
    <div className="flex h-screen">
      <Sidebar nav={nav} account={{ name, workspace }} isAdmin={admin} />
      <div className="flex-1 overflow-y-auto">{children}</div>
      <ChatDrawer />
    </div>
  )
}
