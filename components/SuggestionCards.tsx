'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'

type Suggestion = { jtbd_slug: string; reason: string }

export function SuggestionCards({ titleBySlug }: { titleBySlug: Record<string, string> }) {
  const [items, setItems] = useState<Suggestion[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const started = useRef(false)

  // Mirrors BriefPanel: a ref guard rather than a state flag, so a double
  // click cannot start two overlapping generations.
  const inFlight = useRef(false)

  async function load(regenerate = false) {
    if (inFlight.current) return
    inFlight.current = true
    if (regenerate) setItems(null)
    setError(null)
    try {
      const res = await fetch(`/api/suggestions${regenerate ? '?regenerate=1' : ''}`)
      const json = await res.json().catch(() => ({ error: 'Could not load suggestions.' }))
      if (!res.ok) throw new Error(json.error ?? 'Could not load suggestions.')
      setItems(json.suggestions?.suggestions ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load suggestions.')
    } finally {
      inFlight.current = false
    }
  }

  useEffect(() => {
    if (started.current) return
    started.current = true
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // An empty result after a completed load (and no error) means nothing
  // matched; render nothing rather than an empty section. `null` means
  // still working, and an error always takes precedence over that check —
  // `load` never leaves `items` as a populated-but-empty array alongside an
  // error, but the check is written to make that precedence explicit rather
  // than incidental.
  if (!error && items !== null && items.length === 0) return null

  // While the very first load is in flight there's nothing to show yet and
  // no failed attempt to retry, so the button is disabled and reads
  // "Working…". Once a load — initial or regenerate — has failed, `items`
  // is back to `null` but the user needs a working Regenerate button, not a
  // disabled one, so `error` excludes that case from "still loading".
  const isLoading = items === null && !error

  return (
    <section className="mb-8">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
          Start here
        </h2>
        <button
          type="button"
          onClick={() => void load(true)}
          className="font-[family-name:var(--font-space-mono)] text-xs underline disabled:opacity-50"
          disabled={isLoading}
        >
          {isLoading ? 'Working…' : 'Regenerate'}
        </button>
      </div>
      {error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : items === null ? (
        <p className="text-sm text-[var(--ink-muted)]">Working out where to start…</p>
      ) : (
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
                href={`/projects/new?goal=${encodeURIComponent(
                  titleBySlug[s.jtbd_slug] ?? s.jtbd_slug,
                )}`}
                className="mt-2 inline-block text-sm underline"
              >
                Start a project →
              </Link>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
