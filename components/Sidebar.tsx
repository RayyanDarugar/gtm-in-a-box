'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AccountMenu } from './AccountMenu'
import type { ShellNav } from '@/lib/retrieval/shell'

function GroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-3 pb-1 pt-4 font-[family-name:var(--font-space-mono)] text-xs uppercase tracking-wide text-[var(--ink-muted)]">
      {children}
    </div>
  )
}

function NavLink({
  href, label, count, active, indent,
}: {
  href: string
  label: string
  count?: number
  active: boolean
  indent?: boolean
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-2 rounded px-3 py-1.5 text-sm hover:bg-[var(--surface-muted)] ${
        indent ? 'pl-8' : ''
      }`}
      style={active ? { background: 'var(--surface-muted)', fontWeight: 500 } : undefined}
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && count > 0 && (
        <span className="shrink-0 font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
          {count}
        </span>
      )}
    </Link>
  )
}

export function Sidebar({
  nav,
  account,
  isAdmin,
}: {
  nav: ShellNav
  account: { name: string; workspace: string }
  isAdmin: boolean
}) {
  const pathname = usePathname()
  const on = (href: string) => pathname === href || pathname.startsWith(`${href}/`)

  return (
    <nav className="flex h-full w-64 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface-subtle)]">
      <div className="p-3">
        <Link href="/dashboard" className="block px-3 py-2 text-lg font-semibold">
          GTM in a Box
        </Link>
      </div>

      <div className="flex-1 overflow-y-auto pb-4">
        <GroupLabel>Work</GroupLabel>
        <NavLink
          href="/projects"
          label="Projects"
          count={nav.projects.length}
          active={on('/projects')}
        />
        {nav.projects.map((p) => (
          <NavLink
            key={p.id}
            href={`/projects/${p.id}`}
            label={p.goal}
            active={pathname === `/projects/${p.id}`}
            indent
          />
        ))}
        <NavLink href="/chats" label="Chats" active={on('/chats')} />
        {nav.chats.map((c) => (
          <NavLink
            key={c.id}
            href={`/chats/${c.id}`}
            label={c.title ?? 'Untitled chat'}
            active={pathname === `/chats/${c.id}`}
            indent
          />
        ))}

        <GroupLabel>GTM Library</GroupLabel>
        {nav.bands.map((b) => (
          <NavLink
            key={b.band}
            href={`/dashboard#${encodeURIComponent(b.band)}`}
            label={b.band}
            count={b.count}
            active={false}
          />
        ))}

        <div className="pt-4">
          <NavLink href="/contribute" label="Contribute" active={on('/contribute')} />
          <NavLink href="/hive" label="Who to talk to" active={on('/hive')} />
          {isAdmin && (
            <NavLink
              href="/admin/proposals"
              label="Review proposals"
              count={nav.pendingProposals}
              active={on('/admin/proposals')}
            />
          )}
        </div>
      </div>

      <AccountMenu name={account.name} workspace={account.workspace} />
    </nav>
  )
}
