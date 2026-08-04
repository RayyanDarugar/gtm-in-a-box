import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { getJtbdList, type JtbdSummary } from '@/lib/retrieval/jtbd'
import { isAdmin } from '@/lib/contribute/admin'
import { JtbdCard } from '@/components/JtbdCard'
import { ChatPane } from '@/components/ChatPane'
import { SuggestionCards } from '@/components/SuggestionCards'

export default async function DashboardPage() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data: profile } = await supabase
    .from('profiles').select('org_id, email').eq('id', user.id).maybeSingle()
  if (!profile) redirect('/sign-in')

  // Link only, not a gate — /admin/proposals enforces this itself, on the page
  // and again in every action.
  const showsAdminLink = isAdmin(profile.email as string)

  let jtbds: JtbdSummary[]
  try {
    jtbds = await getJtbdList(supabase)
  } catch {
    return (
      <main className="mx-auto max-w-[1600px] p-6">
        <p className="mt-8 text-[var(--ink-muted)]">Could not load your library right now.</p>
      </main>
    )
  }

  const groups = new Map<string, typeof jtbds>()
  for (const j of jtbds) {
    groups.set(j.stage_group, [...(groups.get(j.stage_group) ?? []), j])
  }

  const titleBySlug: Record<string, string> = {}
  for (const j of jtbds) titleBySlug[j.slug] = j.title

  return (
    <main className="mx-auto max-w-[1600px] p-6">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-5xl font-semibold">Your GTM library</h1>
          <p className="mt-2 text-[var(--ink-muted)]">
            Fifteen jobs, backed by what the hive has actually run.
          </p>
        </div>
        <div className="flex items-center gap-4">
          <Link href="/contribute" className="text-sm underline">
            Contribute a playbook →
          </Link>
          <Link href="/hive" className="text-sm underline">
            Who to talk to →
          </Link>
          {showsAdminLink && (
            <Link href="/admin/proposals" className="text-sm underline">
              Review proposals →
            </Link>
          )}
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* two-thirds: suggestions + library */}
        <div className="lg:col-span-2">
          <SuggestionCards titleBySlug={titleBySlug} />

          {[...groups].map(([group, items]) => (
            <section key={group} className="mb-8">
              <h2 className="mb-3 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
                {group}
              </h2>
              <div className="grid gap-4 md:grid-cols-2">
                {items.map((j) => (
                  <JtbdCard key={j.id} jtbd={j} />
                ))}
              </div>
            </section>
          ))}
        </div>

        {/* one-third: chat */}
        <div className="lg:sticky lg:top-6 lg:h-[calc(100vh-3rem)]">
          <ChatPane />
        </div>
      </div>
    </main>
  )
}
