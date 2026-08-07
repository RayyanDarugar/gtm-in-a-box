'use client'

import { useState } from 'react'
import Link from 'next/link'
import { signOut } from '@/app/(auth)/actions'

export function AccountMenu({ name, workspace }: { name: string; workspace: string }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="relative border-t border-[var(--border)] p-3">
      {open && (
        <div className="absolute bottom-full left-3 right-3 mb-2 flex flex-col gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1 shadow-lg">
          <Link
            href="/account"
            onClick={() => setOpen(false)}
            className="rounded px-3 py-2 text-left text-sm hover:bg-[var(--surface-muted)]"
          >
            Account
          </Link>
          <Link
            href="/team"
            onClick={() => setOpen(false)}
            className="rounded px-3 py-2 text-left text-sm hover:bg-[var(--surface-muted)]"
          >
            Team
          </Link>
          <form action={signOut}>
            <button
              type="submit"
              className="w-full rounded px-3 py-2 text-left text-sm hover:bg-[var(--surface-muted)]"
            >
              Sign out
            </button>
          </form>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 rounded p-2 text-left hover:bg-[var(--surface-muted)]"
      >
        <span
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-xs font-semibold text-white"
          style={{ background: 'var(--navy)' }}
        >
          {name.slice(0, 1).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{name}</span>
          <span className="block truncate text-xs text-[var(--ink-muted)]">{workspace}</span>
        </span>
        <span className="text-xs text-[var(--ink-muted)]">▾</span>
      </button>
    </div>
  )
}
