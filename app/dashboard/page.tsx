import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { getJtbdList } from '@/lib/retrieval/jtbd'
import { JtbdCard } from '@/components/JtbdCard'

export default async function DashboardPage() {
  const supabase = await createServerClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data: profile } = await supabase
    .from('profiles').select('org_id').eq('id', user.id).single()
  if (!profile) redirect('/sign-in')

  const jtbds = await getJtbdList(supabase)

  const groups = new Map<string, typeof jtbds>()
  for (const j of jtbds) {
    groups.set(j.stage_group, [...(groups.get(j.stage_group) ?? []), j])
  }

  return (
    <main className="mx-auto max-w-6xl p-8">
      <header className="mb-10">
        <h1 className="text-5xl font-semibold">Your GTM library</h1>
        <p className="mt-3 text-[var(--ink-muted)]">
          Fifteen jobs, backed by what the hive has actually run. Open one to see how it
          applies to you.
        </p>
      </header>

      {[...groups].map(([group, items]) => (
        <section key={group} className="mb-10">
          <h2 className="mb-4 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
            {group}
          </h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {items.map((j) => (
              <JtbdCard key={j.id} jtbd={j} />
            ))}
          </div>
        </section>
      ))}
    </main>
  )
}
