'use client'

import { useState } from 'react'

/** Surfaces the workspace invite code so a founder can actually hand it to a
 *  co-founder — before this, the code was generated at sign-up and then
 *  never shown anywhere. */
export function InviteCodeBox({ code }: { code: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard access can be denied by the browser; the code is still
      // selectable text right next to the button.
    }
  }

  return (
    <div
      className="flex items-center justify-between gap-4 rounded-lg border border-[var(--border)] p-4"
      style={{ background: 'var(--surface-muted)' }}
    >
      <div>
        <span className="block text-xs font-[family-name:var(--font-space-mono)] uppercase tracking-wide text-[var(--ink-muted)]">
          Invite code
        </span>
        <span className="block font-[family-name:var(--font-space-mono)] text-2xl tracking-widest">
          {code}
        </span>
      </div>
      <button
        type="button"
        onClick={copy}
        className="shrink-0 rounded border border-[var(--border)] px-4 py-2 text-sm hover:bg-[var(--surface)]"
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}
