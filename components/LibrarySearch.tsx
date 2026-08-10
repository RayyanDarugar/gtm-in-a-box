'use client'

import { useMemo, useState } from 'react'
import { JtbdCard } from './JtbdCard'
import { searchLibrary, type PlaybookSearchRow } from '@/lib/retrieval/search'
import type { JtbdSummary } from '@/lib/retrieval/jtbd'

export function LibrarySearch({
  jtbds,
  playbooks,
}: {
  jtbds: JtbdSummary[]
  playbooks: PlaybookSearchRow[]
}) {
  const [query, setQuery] = useState('')

  const results = useMemo(
    () => searchLibrary(jtbds, playbooks, query),
    [jtbds, playbooks, query],
  )

  const groups = useMemo(() => {
    const map = new Map<string, typeof results>()
    for (const r of results) {
      map.set(r.jtbd.stage_group, [...(map.get(r.jtbd.stage_group) ?? []), r])
    }
    return map
  }, [results])

  const isSearching = query.trim().length > 0

  return (
    <div>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search jobs and strategies — e.g. cold outreach, design partners"
        aria-label="Search the GTM library"
        className="mb-8 w-full rounded border border-[var(--border)] p-3 text-base"
        style={{ background: 'var(--surface)' }}
      />

      {isSearching && (
        <p className="mb-6 font-[family-name:var(--font-space-mono)] text-sm text-[var(--ink-muted)]">
          {results.length === 0
            ? `No matches for "${query}"`
            : `${results.length} job${results.length === 1 ? '' : 's'} match "${query}"`}
        </p>
      )}

      {[...groups].map(([group, items]) => (
        <section key={group} id={group} className="mb-10 scroll-mt-6">
          <h2 className="mb-4 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
            {group}
          </h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {items.map(({ jtbd, matchedPlaybookCount }) => (
              <JtbdCard
                key={jtbd.id}
                jtbd={jtbd}
                matchedPlaybookCount={isSearching ? matchedPlaybookCount : 0}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
