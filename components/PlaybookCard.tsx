'use client'

import { useState } from 'react'
import { ConfidenceBadge } from './ConfidenceBadge'
import { SaveButton } from './SaveButton'
import type { PlaybookWithRelations } from '@/lib/types'

function Field({ label, value }: { label: string; value: string | null }) {
  if (!value) return null
  return (
    <div className="mt-3">
      <div className="font-[family-name:var(--font-space-mono)] text-xs uppercase text-[var(--ink-muted)]">
        {label}
      </div>
      <p className="mt-1 whitespace-pre-wrap text-sm">{value}</p>
    </div>
  )
}

export function PlaybookCard({
  playbook,
  saved,
}: {
  playbook: PlaybookWithRelations
  saved: boolean
}) {
  const [open, setOpen] = useState(false)

  return (
    <article
      className="rounded-lg border p-5"
      style={{ borderColor: 'var(--border)', background: 'var(--surface)', borderLeft: '3px solid var(--biloba)' }}
    >
      <div className="flex items-start justify-between gap-2">
        <button onClick={() => setOpen(!open)} className="flex-1 text-left">
          <div className="flex flex-wrap items-center gap-2">
            <ConfidenceBadge level={playbook.confidence} />
            <span className="font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
              {playbook.contributor?.name ?? 'Unknown'} · {playbook.company_slug ?? '—'}
            </span>
          </div>
          <h4 className="mt-2 text-lg font-semibold">{playbook.one_sentence}</h4>
        </button>
        <SaveButton playbookId={playbook.id} saved={saved} />
      </div>

      {open && (
        <div className="mt-4 border-t border-[var(--border)] pt-2">
          <Field label="What we tried" value={playbook.what_we_tried} />
          <Field label="Use this when" value={playbook.use_when} />
          <Field label="Do NOT use this when" value={playbook.do_not_use_when} />
          <Field label="What worked" value={playbook.what_worked} />
          <Field label="What did not work" value={playbook.what_did_not_work} />
          <Field label="Inputs required" value={playbook.inputs_required} />
          <Field label="Outputs produced" value={playbook.outputs_produced} />
          <Field label="Evidence" value={playbook.evidence} />
          <Field label="Customize it by" value={playbook.customization} />
          <Field label="Open questions" value={playbook.open_questions} />
          <Field label="Owner and last reviewed" value={playbook.owner_reviewed} />

          {playbook.assets.length > 0 && (
            <div className="mt-4">
              <div className="font-[family-name:var(--font-space-mono)] text-xs uppercase text-[var(--ink-muted)]">
                Tools and assets
              </div>
              <ul className="mt-1 flex flex-col gap-1 text-sm">
                {playbook.assets.map((a) => (
                  <li key={a.id}>
                    {a.url && /^https?:\/\//.test(a.url) ? (
                      <a href={a.url} target="_blank" rel="noreferrer" className="underline">
                        {a.label || a.url}
                      </a>
                    ) : (
                      <span>{a.label}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </article>
  )
}
