'use client'

import { useEffect, useRef, useState } from 'react'
import type { Brief } from '@/lib/prompts/schemas'

export function BriefPanel({ jtbdId, orgName }: { jtbdId: string; orgName: string }) {
  const [brief, setBrief] = useState<Brief | null>(null)
  const [stale, setStale] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Guards against React StrictMode's double-invoked effect (and any other
  // re-render race) firing two overlapping POSTs for the same jtbdId — a
  // cold generation runs ~72s, so a duplicate is not cheap.
  const inFlightFor = useRef<string | null>(null)

  async function load(regenerate = false) {
    if (inFlightFor.current === jtbdId) return
    inFlightFor.current = jtbdId
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(
        `/api/brief/${jtbdId}${regenerate ? '?regenerate=1' : ''}`,
        { method: 'POST' },
      )
      const json = await res.json().catch(() => ({ error: 'Could not generate the brief.' }))
      if (!res.ok) throw new Error(json.error ?? 'Could not generate the brief.')
      setBrief(json.brief)
      setStale(Boolean(json.stale))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    } finally {
      inFlightFor.current = null
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jtbdId])

  return (
    <section
      className="rounded-lg border-2 p-6"
      style={{ borderColor: 'var(--navy)', background: 'var(--surface)' }}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-semibold">For {orgName}</h2>
        <button
          onClick={() => load(true)}
          disabled={loading}
          className="font-[family-name:var(--font-space-mono)] text-xs underline disabled:opacity-50"
        >
          {loading ? 'Working…' : 'Regenerate'}
        </button>
      </div>

      {stale && (
        <p className="mt-2 text-sm" style={{ color: 'var(--persimmon)' }}>
          New playbooks have landed since this was written. Regenerate to include them.
        </p>
      )}

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
      {loading && !brief && <p className="mt-4 text-sm text-[var(--ink-muted)]">Reading the hive…</p>}

      {brief && (
        <div className="mt-4 flex flex-col gap-5">
          <p>{brief.what_it_is}</p>
          <p>{brief.why_now}</p>

          {brief.hive_learnings.length > 0 && (
            <div>
              <h3 className="font-semibold">What the hive learned</h3>
              <ul className="mt-2 list-disc pl-5">
                {brief.hive_learnings.map((l, i) => (
                  <li key={i}>
                    {l.point}{' '}
                    <a href={`#playbook-${l.playbook_id}`}
                      className="font-[family-name:var(--font-space-mono)] text-xs underline">
                      source
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {brief.avoid.length > 0 && (
            <div>
              <h3 className="font-semibold">What to avoid</h3>
              <ul className="mt-2 list-disc pl-5">
                {brief.avoid.map((a, i) => (
                  <li key={i}>
                    {a.point}{' '}
                    <a href={`#playbook-${a.playbook_id}`}
                      className="font-[family-name:var(--font-space-mono)] text-xs underline">
                      source
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <h3 className="font-semibold">Start here</h3>
            <ol className="mt-2 list-decimal pl-5">
              {brief.first_steps.map((s, i) => <li key={i}>{s}</li>)}
            </ol>
          </div>

          {brief.who_to_talk_to.length > 0 && (
            <div>
              <h3 className="font-semibold">Who to talk to</h3>
              <ul className="mt-2 list-disc pl-5">
                {brief.who_to_talk_to.map((w, i) => (
                  <li key={i}><strong>{w.contributor}</strong> — {w.why}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
