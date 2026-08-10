'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Candidate } from '@/lib/ingest/schema'
import { CandidateList } from '@/components/CandidateList'
import { CONTROL, Field, SuccessBanner } from '@/components/PlaybookForm'

type IngestPanelProps =
  | { destination: 'play'; titleBySlug: Record<string, string> }
  | { destination: 'context' }

/**
 * Turns a document into draft playbooks, or files it as company context —
 * whichever destination the page it's rendered on already answers. A
 * textarea and a file input feed one of two endpoints depending on that
 * destination.
 *
 * Writes nothing itself for the "play" path: a successful extraction only
 * hands its candidates to CandidateList, which owns the save.
 */
export function IngestPanel(props: IngestPanelProps) {
  const { destination } = props
  const router = useRouter()
  const [text, setText] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [label, setLabel] = useState('')
  const [notes, setNotes] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [contextSaved, setContextSaved] = useState<string | null>(null)
  // null: nothing extracted yet. []: extraction ran and found nothing — a
  // normal outcome, rendered as ordinary text rather than an error.
  const [candidates, setCandidates] = useState<Candidate[] | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  // Mirrors SuggestionCards: a ref guard rather than a state flag, so a
  // double click cannot start two overlapping requests.
  const inFlight = useRef(false)

  // A zero-byte file (e.g. an accidental empty selection) mirrors the
  // server's own condition (`file.size > 0`) so a real typed answer is never
  // silently dropped in favour of a file that has nothing in it.
  const fileChosen = file !== null && file.size > 0

  function clearFile() {
    setFile(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setError(null)
    setContextSaved(null)
    setCandidates(null)

    // A chosen file wins over pasted text — the server resolves it the same
    // way, so this just keeps the UI honest about which one will be read.
    // `fileChosen` already excludes a zero-byte file, so an empty selection
    // falls through to the typed text instead of tripping the server's
    // "Nothing to read here" with text that was sitting right there.
    const form = new FormData()
    if (fileChosen && file) {
      form.set('file', file)
    } else {
      form.set('text', text)
    }
    if (destination === 'context') form.set('label', label)
    if (destination === 'play') form.set('notes', notes)

    const url = destination === 'play' ? '/api/ingest/extract' : '/api/ingest/context'

    try {
      let res: Response
      try {
        res = await fetch(url, { method: 'POST', body: form })
      } catch {
        throw new Error('Could not reach the server. Check your connection and try again.')
      }
      const json = await res.json().catch(() => null)
      if (!res.ok) {
        // The extractor's messages are written for the founder and already
        // say what to do — render the server's message verbatim rather than
        // replacing it with something generic.
        throw new Error(json?.error ?? 'Something went wrong. Try again.')
      }
      if (!json) throw new Error('Something went wrong. Try again.')

      if (destination === 'context') {
        setContextSaved('Saved. Your next brief will use it.')
        // Unlike the play branch's terminal handoff to CandidateList, this
        // section exists to manage a collection — filing one document doesn't
        // mean the founder is done, so the form stays up for the next one.
        // Clear what would otherwise carry over into a second submission.
        setText('')
        setLabel('')
        clearFile()
        // /api/ingest/context is a plain API route, not a server action —
        // there is no revalidatePath to pick this up server-side. Without
        // this, the company context list on /team stays on whatever it
        // rendered at page load, so a first upload here would show this
        // success banner sitting above a list still claiming "Nothing filed
        // yet."
        // Mirrors CandidateList's own router.refresh() after its save.
        router.refresh()
      } else {
        setCandidates(Array.isArray(json.candidates) ? json.candidates : [])
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.')
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  if (props.destination === 'play' && candidates !== null && candidates.length > 0) {
    return <CandidateList candidates={candidates} titleBySlug={props.titleBySlug} />
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Unlike the play branch's CandidateList handoff, a saved context
          document doesn't replace the form — it confirms alongside it, so a
          second upload doesn't need a reload. See handleSubmit above. */}
      {destination === 'context' && contextSaved && <SuccessBanner message={contextSaved} />}
      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        {destination === 'context' && (
          <Field name="label" label="Label" help="A short name for this document, e.g. 'positioning doc'.">
            <input
              id="label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className={CONTROL}
            />
          </Field>
        )}

        <Field
          name="text"
          label="Paste the text"
          help={fileChosen ? 'A file is selected below — this will be ignored.' : undefined}
        >
          <textarea
            id="text"
            rows={8}
            value={text}
            disabled={fileChosen}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste a transcript, notes, or a strategy doc…"
            className={`${CONTROL} disabled:opacity-50`}
          />
        </Field>

        <div className="flex flex-col gap-1">
          <Field name="file" label="Or upload a PDF">
            <input
              id="file"
              ref={fileInputRef}
              type="file"
              accept="application/pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="text-sm"
            />
          </Field>
          {fileChosen && (
            <button type="button" onClick={clearFile} className="self-start text-xs underline">
              Remove {file!.name} — use the pasted text instead
            </button>
          )}
        </div>

        {destination === 'play' && (
          <Field
            name="notes"
            label="Anything we should look for? (optional)"
            help="Name the concepts or processes worth pulling out — an approach spread across a long conversation is the easiest thing to miss. This points at what matters; it can't add facts the document doesn't contain."
          >
            <textarea
              id="notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. we spent most of this on how we run design-partner discovery"
              className={CONTROL}
            />
          </Field>
        )}

        {candidates !== null && candidates.length === 0 && (
          <p className="text-sm text-[var(--ink-muted)]">
            Couldn&apos;t find a play in this — it may be too short, or not about something you ran.
          </p>
        )}

        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

        <button
          type="submit"
          disabled={pending || (!fileChosen && !text.trim())}
          className="rounded p-3 font-medium text-white disabled:opacity-50"
          style={{ background: 'var(--navy)' }}
        >
          {pending
            ? destination === 'play' ? 'Reading…' : 'Saving…'
            : destination === 'play' ? 'Find plays' : 'Save context'}
        </button>
      </form>
    </div>
  )
}
