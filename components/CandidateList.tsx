'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Candidate } from '@/lib/ingest/schema'
import { SuccessBanner } from '@/components/PlaybookForm'

/** How many of a candidate's fields the model could not ground in the
 *  document — every free-text field it returns holds the literal string
 *  `[NEED FROM YOU] <what is missing>` when it couldn't find an answer. */
function markerCount(candidate: Candidate): number {
  return Object.values(candidate).filter(
    (v) => typeof v === 'string' && /\[NEED\b/i.test(v),
  ).length
}

type SaveResult = { saved: number; total: number }

/**
 * Chooses among extraction candidates and saves the checked ones. Owns no
 * fetch until Save is pressed — everything up to here (the document, the
 * model call) already happened in IngestPanel, which handed this list over
 * once, unchanged for the life of this component.
 */
export function CandidateList({
  candidates,
  titleBySlug,
}: {
  candidates: Candidate[]
  titleBySlug: Record<string, string>
}) {
  const router = useRouter()
  // Checked by default: the common case is keeping most of what was found,
  // and making someone tick three boxes to accept a good extraction is
  // friction for no gain.
  const [checked, setChecked] = useState<boolean[]>(() => candidates.map(() => true))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<SaveResult | null>(null)
  // Mirrors SuggestionCards: a ref guard rather than a state flag, so a
  // double click cannot start two overlapping saves.
  const inFlight = useRef(false)

  const selectedCount = checked.filter(Boolean).length

  async function handleSave() {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setError(null)

    const selected = candidates.filter((_, i) => checked[i])

    try {
      let res: Response
      try {
        res = await fetch('/api/ingest/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ candidates: selected }),
        })
      } catch {
        throw new Error('Could not reach the server. Check your connection and try again.')
      }
      const json = await res.json().catch(() => null)
      if (!res.ok) throw new Error(json?.error ?? 'Could not save these drafts. Try again.')

      const saved = typeof json?.saved === 'number' ? json.saved : 0
      setResult({ saved, total: selected.length })
      // No revalidatePath server-side (the save route deliberately has none)
      // — this is the client-side equivalent, so anything server-rendered
      // elsewhere on the page picks up the new drafts without a full reload.
      router.refresh()
    } catch (e) {
      // A failed request here always means zero rows were written — every
      // early-return in /api/ingest/save happens before the per-candidate
      // insert loop, so a non-2xx response is never a partial write. The
      // selection is left exactly as the user set it and the button
      // re-enables, so retrying is safe and nothing extracted is lost.
      setError(e instanceof Error ? e.message : 'Could not save these drafts. Try again.')
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  // A full save (saved === total) is terminal and clean — swap the whole
  // list for a confirmation, matching PlaybookForm's own success treatment.
  if (result && result.saved === result.total) {
    return (
      <SuccessBanner
        message={`Saved ${result.saved} draft${result.saved === 1 ? '' : 's'}.`}
      />
    )
  }

  // A short save (saved < total) means some inserts failed server-side.
  // Resubmitting the same batch would duplicate the ones that already
  // landed, since /api/ingest/save has no idempotency key and the client has
  // no way to tell which candidate failed — so retry is never offered here.
  // But the extracted candidates are still sitting in `candidates`, and the
  // only alternative recovery is a full, paid re-extraction of a document
  // the browser already read once. So the list stays on screen, read-only,
  // so the founder can see what was found and copy anything they need.
  const partial = result !== null && result.saved < result.total

  return (
    <div className="flex flex-col gap-5">
      {partial && (
        <p
          role="status"
          className="rounded-lg border-2 p-4 text-sm"
          style={{ borderColor: 'var(--border)' }}
        >
          {`Saved ${result.saved} of ${result.total} draft${result.total === 1 ? '' : 's'} — the rest were not saved. `}
          Retrying isn&apos;t offered here, since it could duplicate the ones that already saved.
          Everything that was extracted is still listed below.
        </p>
      )}

      <ul className="flex flex-col gap-3">
        {candidates.map((c, i) => {
          const markers = markerCount(c)
          return (
            <li
              key={i}
              className="rounded-lg border p-4"
              style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
            >
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={checked[i]}
                  disabled={partial}
                  onChange={() =>
                    setChecked((prev) => prev.map((v, j) => (j === i ? !v : v)))
                  }
                  className="mt-1 disabled:opacity-50"
                />
                <span className="flex flex-col gap-1">
                  {/* summary is a scan line and is never saved; one_sentence is
                      what this playbook will actually be called everywhere it
                      is read, so show it here rather than letting someone
                      choose by a string that gets thrown away. */}
                  <span className="font-semibold">{c.summary}</span>
                  <span className="text-sm">{c.one_sentence}</span>
                  <span className="text-sm text-[var(--ink-muted)]">
                    {titleBySlug[c.jtbd_slug] ?? c.jtbd_slug}
                  </span>
                  {markers > 0 && (
                    <span className="font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
                      {markers} field{markers === 1 ? '' : 's'} need{markers === 1 ? 's' : ''} you
                    </span>
                  )}
                </span>
              </label>
            </li>
          )
        })}
      </ul>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      <button
        type="button"
        onClick={() => void handleSave()}
        disabled={pending || selectedCount === 0 || partial}
        className="rounded p-3 font-medium text-white disabled:opacity-50"
        style={{ background: 'var(--navy)' }}
      >
        {partial
          ? 'Saving disabled — see the note above'
          : pending
            ? 'Saving…'
            : `Save ${selectedCount} draft${selectedCount === 1 ? '' : 's'}`}
      </button>
    </div>
  )
}
