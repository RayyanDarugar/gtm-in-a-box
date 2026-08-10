import { notFound, redirect } from 'next/navigation'
import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { getJtbdBySlug, getPlaybooksForJtbd } from '@/lib/retrieval/jtbd'
import { getSavedPlaybookIds } from '@/lib/retrieval/saved'
import { BriefPanel } from '@/components/BriefPanel'
import { PlaybookCard } from '@/components/PlaybookCard'
import type { Org } from '@/lib/types'

export default async function LibraryDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const supabase = await createServerClient()

  let jtbd
  try {
    jtbd = await getJtbdBySlug(supabase, slug)
  } catch {
    return (
      <main className="mx-auto max-w-4xl p-8">
        <Link href="/dashboard"
          className="font-[family-name:var(--font-space-mono)] text-xs underline">
          ← Library
        </Link>
        <p className="mt-8 text-[var(--ink-muted)]">Could not load this strategy right now.</p>
      </main>
    )
  }
  if (!jtbd) notFound()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data: profile } = await supabase
    .from('profiles').select('org_id').eq('id', user.id).single()
  if (!profile) redirect('/sign-in')

  const { data: org } = await supabase
    .from('orgs').select('*').eq('id', profile.org_id).single<Org>()

  let playbooks
  try {
    playbooks = await getPlaybooksForJtbd(supabase, jtbd.id)
  } catch {
    return (
      <main className="mx-auto max-w-4xl p-8">
        <Link href="/dashboard"
          className="font-[family-name:var(--font-space-mono)] text-xs underline">
          ← Library
        </Link>
        <p className="mt-8 text-[var(--ink-muted)]">Could not load this strategy right now.</p>
      </main>
    )
  }

  // Bookmarks are a nice-to-have on this page, not load-bearing — a failed
  // lookup just renders every card as unsaved rather than losing the page.
  let savedIds = new Set<string>()
  try {
    savedIds = await getSavedPlaybookIds(supabase)
  } catch {
    // fall through with an empty set
  }

  return (
    <main className="mx-auto max-w-4xl p-8">
      <Link href="/dashboard"
        className="font-[family-name:var(--font-space-mono)] text-xs underline">
        ← Library
      </Link>

      <header className="mt-4 mb-8">
        <h1 className="text-5xl font-semibold">{jtbd.title}</h1>
        <p className="mt-3 text-[var(--ink-muted)]">{jtbd.so_that}</p>
      </header>

      {/* Layer 1 — human guide */}
      {jtbd.guide_md && (
        <section className="mb-8 rounded-lg bg-[var(--surface-muted)] p-6">
          <pre className="whitespace-pre-wrap font-[family-name:var(--font-poppins)] text-sm">
            {jtbd.guide_md}
          </pre>
        </section>
      )}

      {/* Layer 2 — personalized AI brief */}
      <BriefPanel jtbdId={jtbd.id} orgName={org?.name ?? 'your company'} />

      {/* Layer 3 — verbatim playbooks */}
      <section className="mt-10">
        <h2 className="mb-4 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
          {playbooks.length > 0
            ? `${playbooks.length} strateg${playbooks.length === 1 ? 'y' : 'ies'} from the hive`
            : 'No strategies yet'}
        </h2>

        {playbooks.length === 0 ? (
          <div className="rounded-lg border-2 p-6" style={{ borderColor: 'var(--gap)' }}>
            <p className="font-semibold">Nobody in the hive has documented this job yet.</p>
            <p className="mt-2 text-sm text-[var(--ink-muted)]">
              The brief above is general guidance, not hive-validated experience. If you run
              this, contribute what you learned so the next founder gets the real thing.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {playbooks.map((p) => (
              <div key={p.id} id={`playbook-${p.id}`}>
                <PlaybookCard playbook={p} saved={savedIds.has(p.id)} />
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  )
}
