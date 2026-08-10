import Link from 'next/link'
import { ConfidenceBadge } from './ConfidenceBadge'
import { bandAccent } from '@/lib/brand'
import type { JtbdSummary } from '@/lib/retrieval/jtbd'

export function JtbdCard({
  jtbd,
  matchedPlaybookCount = 0,
}: {
  jtbd: JtbdSummary
  matchedPlaybookCount?: number
}) {
  const empty = jtbd.playbook_count === 0

  return (
    <Link
      href={`/library/${jtbd.slug}`}
      className="flex flex-col gap-3 rounded-lg border p-5 transition hover:shadow-md"
      style={{
        borderColor: empty ? 'var(--gap)' : 'var(--border)',
        borderLeft: `3px solid ${empty ? 'var(--gap)' : bandAccent(jtbd.stage_group)}`,
        background: 'var(--surface)',
      }}
    >
      <h3 className="text-xl font-semibold">{jtbd.title}</h3>
      <p className="text-sm text-[var(--ink-muted)]">{jtbd.so_that}</p>

      <div className="mt-auto flex items-center gap-2 pt-2">
        {empty ? (
          <span
            className="rounded-full px-2 py-0.5 font-[family-name:var(--font-space-mono)] text-xs"
            style={{ backgroundColor: 'var(--gap)' }}
          >
            Nobody has run this yet
          </span>
        ) : (
          <>
            <span className="font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
              {jtbd.playbook_count} strateg{jtbd.playbook_count === 1 ? 'y' : 'ies'}
            </span>
            <ConfidenceBadge level={jtbd.top_confidence} />
          </>
        )}
        {matchedPlaybookCount > 0 && (
          <span className="font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
            {matchedPlaybookCount} matching strateg{matchedPlaybookCount === 1 ? 'y' : 'ies'}
          </span>
        )}
      </div>
    </Link>
  )
}
