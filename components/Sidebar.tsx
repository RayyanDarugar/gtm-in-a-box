'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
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

/** Rotates rather than swapping glyphs, so the state change reads as one
 *  object moving instead of two icons trading places. */
function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 12 12"
      aria-hidden="true"
      className="h-3 w-3 shrink-0 transition-transform"
      style={{ transform: open ? 'rotate(90deg)' : 'none' }}
    >
      <path d="M4 2.5 L8 6 L4 9.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )
}

function GroupLabel({
  children,
  icon,
  open,
  onToggle,
  controls,
}: {
  children: React.ReactNode
  icon?: React.ReactNode
  /** Omit both `open` and `onToggle` to render a plain, non-collapsible heading. */
  open?: boolean
  onToggle?: () => void
  controls?: string
}) {
  const inner = (
    <>
      {icon}
      {children}
    </>
  )
  const className =
    'flex w-full items-center gap-1.5 px-3 pb-1 pt-4 font-[family-name:var(--font-space-mono)] text-xs uppercase tracking-wide text-[var(--ink-muted)]'

  if (!onToggle) return <div className={className}>{inner}</div>

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={controls}
      className={`${className} text-left transition hover:text-[var(--ink)]`}
    >
      {inner}
      <span className="ml-auto">
        <Chevron open={open ?? false} />
      </span>
    </button>
  )
}

/**
 * A navigable row that also collapses what sits under it. The toggle is a
 * sibling of the link, never a child — a <button> inside an <a> is invalid
 * HTML, and it would mean every click on the chevron also followed the link.
 *
 * Pass `onToggle: undefined` when there is nothing to collapse and the row
 * renders bare, so the caller never has to repeat the link it wraps.
 */
function CollapsibleNavRow({
  open,
  onToggle,
  controls,
  label,
  children,
}: {
  open: boolean
  onToggle?: () => void
  controls: string
  label: string
  children: React.ReactNode
}) {
  if (!onToggle) return <>{children}</>

  return (
    <div className="flex items-center">
      <div className="min-w-0 flex-1">{children}</div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={controls}
        aria-label={`${open ? 'Hide' : 'Show'} ${label}`}
        className="mr-1 rounded p-1 text-[var(--ink-muted)] transition hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
      >
        <Chevron open={open} />
      </button>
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

  // GTM Library and GTM Tools start closed — they are the two long category
  // lists, and hiding them is the point. Everything else stays visible.
  //
  // A section that contains the page you are on opens regardless, so the
  // sidebar never hides where you currently are. This is computed in the
  // initialiser rather than an effect: it runs identically on the server and
  // the client, so there is no hydration mismatch and no first-paint flicker.
  const [open, setOpen] = useState(() => ({
    projects: true,
    chats: true,
    contribute: true,
    library: pathname === '/dashboard',
    tools: pathname === '/tools',
  }))
  const toggle = (key: keyof typeof open) => () =>
    setOpen((prev) => ({ ...prev, [key]: !prev[key] }))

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

        {/* Projects and Chats only get a toggle when they have something to
            hide — a chevron over an empty list is a control that does nothing. */}
        <CollapsibleNavRow
          open={open.projects}
          onToggle={nav.projects.length > 0 ? toggle('projects') : undefined}
          controls="nav-projects"
          label="your recent projects"
        >
          <NavLink
            href="/projects"
            label="Projects"
            icon={<ProjectsIcon />}
            count={nav.projects.length}
            active={on('/projects')}
          />
        </CollapsibleNavRow>
        <div id="nav-projects" hidden={!open.projects}>
          {nav.projects.map((p) => (
            <NavLink
              key={p.id}
              href={`/projects/${p.id}`}
              label={p.goal}
              active={pathname === `/projects/${p.id}`}
              indent
            />
          ))}
        </div>

        <CollapsibleNavRow
          open={open.chats}
          onToggle={nav.chats.length > 0 ? toggle('chats') : undefined}
          controls="nav-chats"
          label="your recent chats"
        >
          <NavLink href="/chats" label="Chats" icon={<ChatsIcon />} active={on('/chats')} />
        </CollapsibleNavRow>
        <div id="nav-chats" hidden={!open.chats}>
          {nav.chats.map((c) => (
            <NavLink
              key={c.id}
              href={`/chats/${c.id}`}
              label={c.title ?? 'Untitled chat'}
              active={pathname === `/chats/${c.id}`}
              indent
            />
          ))}
        </div>

        <NavLink
          href="/saved"
          label="Saved strategies"
          icon={<BookmarkIcon />}
          count={nav.savedPlaybookCount}
          active={on('/saved')}
        />

        <GroupLabel
          icon={<LibraryIcon className="h-3.5 w-3.5" />}
          open={open.library}
          onToggle={toggle('library')}
          controls="nav-library"
        >
          GTM Library
        </GroupLabel>
        <div id="nav-library" hidden={!open.library}>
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
        </div>

        <div className="pt-4">
          <CollapsibleNavRow
            open={open.contribute}
            onToggle={toggle('contribute')}
            controls="nav-contribute"
            label="what you can contribute"
          >
            <NavLink
              href="/contribute"
              label="Contribute"
              icon={<ContributeIcon />}
              active={on('/contribute')}
            />
          </CollapsibleNavRow>
          <div id="nav-contribute" hidden={!open.contribute}>
            {/* Exact matches: '/contribute' is a prefix of the other two, so a
                startsWith check would mark all three active at once. */}
            <NavLink
              href="/contribute"
              label="Strategy"
              active={pathname === '/contribute'}
              indent
            />
            <NavLink
              href="/contribute/context"
              label="Company context"
              active={pathname === '/contribute/context'}
              indent
            />
            <NavLink
              href="/contribute/tools"
              label="Tools"
              active={pathname === '/contribute/tools'}
              indent
            />
          </div>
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

        <GroupLabel
          icon={<ToolsIcon className="h-3.5 w-3.5" />}
          open={open.tools}
          onToggle={toggle('tools')}
          controls="nav-tools"
        >
          GTM Tools
        </GroupLabel>
        <div id="nav-tools" hidden={!open.tools}>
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
      </div>

      <AccountMenu name={account.name} workspace={account.workspace} />
    </nav>
  )
}
