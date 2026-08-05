import { createServerClient } from '@/lib/supabase/server'
import { getJtbdList, type JtbdSummary } from '@/lib/retrieval/jtbd'
import { getPlaybookSearchIndex, type PlaybookSearchRow } from '@/lib/retrieval/search'
import { LibrarySearch } from '@/components/LibrarySearch'
import { ChatScreen } from '@/components/ChatScreen'
import { SuggestionCards } from '@/components/SuggestionCards'

export default async function DashboardPage() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()

  // The layout has already confirmed the session; this is a data read for
  // suggestions, not a gate.
  const { data: profile } = await supabase
    .from('profiles').select('org_id').eq('id', user?.id ?? '').maybeSingle()

  let jtbds: JtbdSummary[]
  let playbookIndex: PlaybookSearchRow[]
  try {
    // Both throw; the search index is small (a few fields per published
    // playbook) and is what lets search run client-side with no round trip.
    ;[jtbds, playbookIndex] = await Promise.all([
      getJtbdList(supabase),
      getPlaybookSearchIndex(supabase),
    ])
  } catch {
    return (
      <main className="mx-auto max-w-[1600px] p-6">
        <p className="mt-8 text-[var(--ink-muted)]">Could not load your library right now.</p>
      </main>
    )
  }

  const titleBySlug: Record<string, string> = {}
  for (const j of jtbds) titleBySlug[j.slug] = j.title

  return (
    <main className="mx-auto max-w-[1600px] p-6">
      <header className="mb-8">
        <h1 className="text-5xl font-semibold">Your GTM library</h1>
        <p className="mt-2 text-[var(--ink-muted)]">
          Fifteen jobs, backed by what the hive has actually run.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* two-thirds: suggestions + library */}
        <div className="lg:col-span-2">
          <SuggestionCards titleBySlug={titleBySlug} />

          <LibrarySearch jtbds={jtbds} playbooks={playbookIndex} />
        </div>

        {/* one-third: chat */}
        <div className="lg:sticky lg:top-6 lg:h-[calc(100vh-3rem)]">
          <ChatScreen initialChatId={null} initialTurns={[]} />
        </div>
      </div>
    </main>
  )
}
