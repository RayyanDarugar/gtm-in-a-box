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

  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, email, org_id')
    .eq('id', user.id)
    .maybeSingle()
  if (!profile) redirect('/sign-in')

  const admin = isAdmin(profile.email as string)

  const { data: org } = await supabase
    .from('orgs').select('name').eq('id', profile.org_id).maybeSingle()

  // A failing sidebar query must not take down the page inside it.
  let nav: ShellNav = { bands: [], chats: [], pendingProposals: 0 }
  try {
    nav = await getShellNav(supabase, { admin })
  } catch {
    // Reduced sidebar: links still work, counts and recent chats are absent.
  }

  const name = ((profile.full_name as string | null)?.trim() || (profile.email as string))
  const workspace = (org?.name as string | undefined) ?? 'Your workspace'

  return (
    <div className="flex h-screen">
      <Sidebar nav={nav} account={{ name, workspace }} isAdmin={admin} />
      <div className="flex-1 overflow-y-auto">{children}</div>
      <ChatDrawer />
    </div>
  )
}
