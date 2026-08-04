'use client'

import { parseCitations } from '@/lib/citations'

export function CitedText({
  text,
  validIds,
  slugById,
}: {
  text: string
  validIds: string[]
  slugById: Record<string, string>
}) {
  const { segments } = parseCitations(text, validIds)
  return (
    <>
      {segments.map((s, i) => {
        if (s.kind === 'text') {
          return (
            <span key={i} className="whitespace-pre-wrap">{s.text}</span>
          )
        }
        const slug = slugById[s.playbookId]
        if (!slug) {
          // No known jtbd slug for this id — a link would be dead, so render
          // plain text instead of a broken anchor.
          return (
            <span
              key={i}
              className="mx-0.5 rounded px-1 font-[family-name:var(--font-space-mono)] text-xs"
              style={{ background: 'var(--surface-muted)' }}
            >
              source
            </span>
          )
        }
        return (
          <a
            key={i}
            href={`/library/${slug}#playbook-${s.playbookId}`}
            title="Jump to the playbook this came from"
            className="mx-0.5 rounded px-1 font-[family-name:var(--font-space-mono)] text-xs underline"
            style={{ background: 'var(--surface-muted)' }}
          >
            source
          </a>
        )
      })}
    </>
  )
}
