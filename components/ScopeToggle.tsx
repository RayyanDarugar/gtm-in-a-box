import Link from 'next/link'
import type { ViewScope } from '@/lib/view-scope'

/** Switches a list page between everyone's work in the org and just the
 *  signed-in founder's own. Plain links with a query param, not client
 *  state — the filtering happens server-side on the next render, same as
 *  every other data-bearing page in this app. */
export function ScopeToggle({ basePath, scope }: { basePath: string; scope: ViewScope }) {
  const tab = (value: ViewScope, label: string) => {
    const active = scope === value
    return (
      <Link
        href={value === 'company' ? basePath : `${basePath}?scope=${value}`}
        aria-current={active ? 'page' : undefined}
        className="rounded-md px-3 py-1 text-sm transition"
        style={
          active
            ? { background: 'var(--surface)', fontWeight: 500 }
            : { color: 'var(--ink-muted)' }
        }
      >
        {label}
      </Link>
    )
  }

  return (
    <div
      className="inline-flex gap-0.5 rounded-lg border border-[var(--border)] p-0.5"
      style={{ background: 'var(--surface-muted)' }}
    >
      {tab('company', 'Company')}
      {tab('mine', 'Mine')}
    </div>
  )
}
