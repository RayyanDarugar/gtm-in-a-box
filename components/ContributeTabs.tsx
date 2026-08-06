'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const TABS = [
  { href: '/contribute', label: 'Playbook' },
  { href: '/contribute/context', label: 'Company context' },
  { href: '/contribute/tools', label: 'Tools' },
] as const

/**
 * Plain links, not client state — each tab is a real URL that can be sent to
 * someone, and the page behind it renders on the server like every other
 * data-bearing page here. Follows components/ScopeToggle.tsx, which is the
 * existing segmented control in this codebase.
 */
export function ContributeTabs() {
  const pathname = usePathname()

  return (
    <nav
      aria-label="What you're contributing"
      className="inline-flex gap-0.5 rounded-lg border border-[var(--border)] p-0.5"
      style={{ background: 'var(--surface-muted)' }}
    >
      {TABS.map((tab) => {
        // Exact match, unlike Sidebar's startsWith: '/contribute' is a prefix
        // of the other two, so a startsWith check would light up every tab at
        // once on the context and tools pages.
        const active = pathname === tab.href
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? 'page' : undefined}
            className="rounded-md px-3 py-1 text-sm transition"
            style={
              active
                ? { background: 'var(--surface)', fontWeight: 500 }
                : { color: 'var(--ink-muted)' }
            }
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
