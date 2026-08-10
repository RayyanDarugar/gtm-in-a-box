import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { getSavedPlaybooks } from '@/lib/retrieval/saved'
import { PlaybookCard } from '@/components/PlaybookCard'

export default async function SavedPlaybooksPage() {
  const supabase = await createServerClient()

  let saved
  try {
    saved = await getSavedPlaybooks(supabase)
  } catch {
    return (
      <main className="mx-auto max-w-4xl p-8">
        <p className="mt-8 text-[var(--ink-muted)]">Could not load your saved strategies right now.</p>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-4xl p-8">
      <header className="mb-8">
        <h1 className="text-5xl font-semibold">Saved strategies</h1>
        <p className="mt-2 text-[var(--ink-muted)]">
          The ones you bookmarked to come back to.
        </p>
      </header>

      {saved.length === 0 ? (
        <div className="rounded-lg border-2 p-6" style={{ borderColor: 'var(--gap)' }}>
          <p className="font-semibold">Nothing saved yet.</p>
          <p className="mt-2 text-sm text-[var(--ink-muted)]">
            Open any strategy in the library and click the bookmark to keep it here.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {saved.map(({ playbook, jtbd }) => (
            <div key={playbook.id}>
              <Link
                href={`/library/${jtbd.slug}#playbook-${playbook.id}`}
                className="font-[family-name:var(--font-space-mono)] text-xs uppercase tracking-wide underline"
                style={{ color: 'var(--ink-muted)' }}
              >
                {jtbd.title}
              </Link>
              <div className="mt-2">
                <PlaybookCard playbook={playbook} saved />
              </div>
            </div>
          ))}
        </div>
      )}
    </main>
  )
}
