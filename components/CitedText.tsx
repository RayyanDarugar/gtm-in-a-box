'use client'

import { parseCitations } from '@/lib/citations'

export function CitedText({ text, validIds }: { text: string; validIds: string[] }) {
  const { segments } = parseCitations(text, validIds)
  return (
    <>
      {segments.map((s, i) =>
        s.kind === 'text' ? (
          <span key={i} className="whitespace-pre-wrap">{s.text}</span>
        ) : (
          <a
            key={i}
            href={`#playbook-${s.playbookId}`}
            title="Jump to the playbook this came from"
            className="mx-0.5 rounded px-1 font-[family-name:var(--font-space-mono)] text-xs underline"
            style={{ background: 'var(--surface-muted)' }}
          >
            source
          </a>
        ),
      )}
    </>
  )
}
