'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AccountMenu } from './AccountMenu'
import {
  BookmarkIcon,
  ChatsIcon,
  ContributeIcon,
  HiveIcon,
  LibraryIcon,
  ProjectsIcon,
  ReviewIcon,
  ToolsIcon,
} from './icons'
import { bandAccent } from '@/lib/brand'
import type { ShellNav } from '@/lib/retrieval/shell'

function GroupLabel({ children, icon }: { children: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-1.5 px-3 pb-1 pt-4 font-[family-name:var(--font-space-mono)] text-xs uppercase tracking-wide text-[var(--ink-muted)]">
      {icon}
      {children}
    </div>
  )
}

function NavLink({
  href, label, icon, count, active, indent, accent,
}: {
  href: string
  label: string
  icon?: React.ReactNode
  count?: number
  active: boolean
  indent?: boolean
  /** A small colored dot shown in place of an icon, for rows (like bands)
   *  that have no fixed icon of their own. */
  accent?: string
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-2 rounded px-3 py-1.5 text-sm transition hover:bg-[var(--surface-muted)] ${
        indent ? 'pl-8' : ''
      }`}
      style={
        active
          ? { background: 'var(--surface-muted)', fontWeight: 500, borderLeft: '2px solid var(--persimmon)' }
          : { borderLeft: '2px solid transparent' }
      }
    >
      {icon}
      {!icon && accent && (
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ background: accent }}
        />
      )}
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
        <Link href="/dashboard" className="flex items-center gap-2 rounded px-3 py-2">
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded"
            style={{ background: 'var(--navy)' }}
          >
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: 'var(--mint)' }} />
          </span>
          <span className="text-lg font-semibold">GTM in a Box</span>
        </Link>
      </div>

      <div className="flex-1 overflow-y-auto pb-4">
        <GroupLabel>Work</GroupLabel>
        <NavLink
          href="/projects"
          label="Projects"
          icon={<ProjectsIcon />}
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
        <NavLink href="/chats" label="Chats" icon={<ChatsIcon />} active={on('/chats')} />
        {nav.chats.map((c) => (
          <NavLink
            key={c.id}
            href={`/chats/${c.id}`}
            label={c.title ?? 'Untitled chat'}
            active={pathname === `/chats/${c.id}`}
            indent
          />
        ))}
        <NavLink
          href="/saved"
          label="Saved playbooks"
          icon={<BookmarkIcon />}
          count={nav.savedPlaybookCount}
          active={on('/saved')}
        />

        <GroupLabel icon={<LibraryIcon className="h-3.5 w-3.5" />}>GTM Library</GroupLabel>
        {nav.bands.map((b) => (
          <NavLink
            key={b.band}
            href={`/dashboard#${encodeURIComponent(b.band)}`}
            label={b.band}
            count={b.count}
            accent={bandAccent(b.band)}
            active={false}
          />
        ))}

        <div className="pt-4">
          <NavLink href="/contribute" label="Contribute" icon={<ContributeIcon />} active={on('/contribute')} />
          <NavLink href="/hive" label="Who to talk to" icon={<HiveIcon />} active={on('/hive')} />
          {isAdmin && (
            <NavLink
              href="/admin/proposals"
              label="Review proposals"
              icon={<ReviewIcon />}
              count={nav.pendingProposals}
              active={on('/admin/proposals')}
            />
          )}
        </div>

        <GroupLabel icon={<ToolsIcon className="h-3.5 w-3.5" />}>GTM Tools</GroupLabel>
        {nav.toolCategories.map((t) => (
          <NavLink
            key={t.category}
            href={`/tools#${encodeURIComponent(t.category)}`}
            label={t.category}
            count={t.count}
            accent={bandAccent(t.category)}
            active={false}
          />
        ))}
      </div>

      <AccountMenu name={account.name} workspace={account.workspace} />
    </nav>
  )
}
