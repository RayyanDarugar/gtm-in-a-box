'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'

type Suggestion = { jtbd_slug: string; reason: string }

export function SuggestionCards({ titleBySlug }: { titleBySlug: Record<string, string> }) {
  const [items, setItems] = useState<Suggestion[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    ;(async () => {
      try {
        const res = await fetch('/api/suggestions')
        const json = await res.json().catch(() => ({ error: 'Could not load suggestions.' }))
        if (!res.ok) throw new Error(json.error ?? 'Could not load suggestions.')
        setItems(json.suggestions?.suggestions ?? [])
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not load suggestions.')
      }
    })()
  }, [])

  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (items === null) {
    return <p className="text-sm text-[var(--ink-muted)]">Working out where to start…</p>
  }
  if (items.length === 0) return null

  return (
    <section className="mb-8">
      <h2 className="mb-3 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
        Start here
      </h2>
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {items.map((s) => (
          <div
            key={s.jtbd_slug}
            className="rounded-lg border-2 p-4 transition hover:shadow-md"
            style={{ borderColor: 'var(--navy)', background: 'var(--surface)' }}
          >
            <Link href={`/library/${s.jtbd_slug}`}>
              <div className="font-semibold">{titleBySlug[s.jtbd_slug] ?? s.jtbd_slug}</div>
              <p className="mt-1 text-sm text-[var(--ink-muted)]">{s.reason}</p>
            </Link>
            <Link
              href={`/projects/new?goal=${encodeURIComponent(`${titleBySlug[s.jtbd_slug] ?? s.jtbd_slug}: ${s.reason}`)}`}
              className="mt-2 inline-block text-sm underline"
            >
              Start a project →
            </Link>
          </div>
        ))}
      </div>
    </section>
  )
}
