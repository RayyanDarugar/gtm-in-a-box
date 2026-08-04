import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { getHiveDirectory, type HiveEntry } from '@/lib/retrieval/hive'
import { ConfidenceBadge } from '@/components/ConfidenceBadge'

export default async function HivePage() {
  const supabase = await createServerClient()

  let entries: HiveEntry[]
  try {
    entries = await getHiveDirectory(supabase)
  } catch {
    return (
      <main className="mx-auto max-w-4xl p-8">
        <Link href="/dashboard" className="font-[family-name:var(--font-space-mono)] text-xs underline">
          ← Library
        </Link>
        <p className="mt-8 text-[var(--ink-muted)]">Could not load the directory right now.</p>
      </main>
    )
  }

  const byPerson = new Map<string, typeof entries>()
  for (const e of entries) {
    byPerson.set(e.contributor.name, [...(byPerson.get(e.contributor.name) ?? []), e])
  }

  return (
    <main className="mx-auto max-w-4xl p-8">
      <Link href="/dashboard" className="font-[family-name:var(--font-space-mono)] text-xs underline">
        ← Library
      </Link>

      <header className="mt-4 mb-8">
        <h1 className="text-5xl font-semibold">Who to talk to</h1>
        <p className="mt-3 text-[var(--ink-muted)]">
          People in the hive who have actually run these jobs. Ask them.
        </p>
      </header>

      {byPerson.size === 0 ? (
        <p className="text-[var(--ink-muted)]">No contributors yet.</p>
      ) : (
        <div className="flex flex-col gap-6">
          {[...byPerson].map(([name, items]) => (
            <section
              key={name}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5"
            >
              <h2 className="text-xl font-semibold">{name}</h2>
              <ul className="mt-3 flex flex-col gap-2">
                {items.map((e) => (
                  <li key={e.jtbdSlug} className="flex flex-wrap items-center gap-2 text-sm">
                    <Link href={`/library/${e.jtbdSlug}`} className="underline">
                      {e.jtbdTitle}
                    </Link>
                    <span className="font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
                      {e.playbookCount} playbook{e.playbookCount === 1 ? '' : 's'}
                    </span>
                    <ConfidenceBadge level={e.topConfidence} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </main>
  )
}
