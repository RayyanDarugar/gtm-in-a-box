'use client'

import { useActionState, useEffect, useState } from 'react'
import { mintApiToken, revokeApiToken, type MintState } from '@/app/(app)/account/actions'
import { connectCommand, connectUrl } from '@/lib/mcp/connect'

export type ApiTokenRow = {
  id: string
  label: string
  created_at: string
  last_used_at: string | null
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard access can be denied; the text beside the button is
      // selectable either way.
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={`Copy ${label}`}
      className="shrink-0 rounded border border-[var(--border)] px-3 py-1.5 text-sm hover:bg-[var(--surface)]"
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  )
}

function when(iso: string | null) {
  if (!iso) return 'never'
  return new Date(iso).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

export function ConnectClaudeBox({
  tokens,
  siteUrl,
}: {
  tokens: ApiTokenRow[]
  /** Empty when NEXT_PUBLIC_SITE_URL is unset; the origin is read on the
   *  client instead, so the command is right in local dev too. */
  siteUrl: string
}) {
  const [mint, mintAction, minting] = useActionState<MintState, FormData>(mintApiToken, {})
  const [revoke, revokeAction] = useActionState(revokeApiToken, {})

  // Resolved after mount because window does not exist during the server
  // render, and a command built without an origin would be wrong rather than
  // merely incomplete.
  const [origin, setOrigin] = useState(siteUrl)
  useEffect(() => {
    if (!siteUrl) setOrigin(window.location.origin)
  }, [siteUrl])

  const command = mint.token && origin ? connectCommand(origin, mint.token) : null
  const url = mint.token && origin ? connectUrl(origin, mint.token) : null

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold">Connect Claude</h2>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          Work with the hive from your own Claude session — search strategies while you
          work, and turn what you just described into a draft strategy without retyping
          it. Drafts stay private to you until you publish them.
        </p>
      </div>

      {mint.error && (
        <p role="alert" className="text-sm text-[var(--persimmon)]">
          {mint.error}
        </p>
      )}
      {revoke.error && (
        <p role="alert" className="text-sm text-[var(--persimmon)]">
          {revoke.error}
        </p>
      )}
      {revoke.ok && <p className="text-sm text-[var(--ink-muted)]">{revoke.ok}</p>}

      {mint.token ? (
        <div
          className="flex flex-col gap-3 rounded-lg border border-[var(--border)] p-4"
          style={{ background: 'var(--surface-muted)' }}
        >
          <p className="text-sm font-medium">
            Here is your token. It is shown once and cannot be recovered — copy it now.
          </p>

          <div className="flex items-center gap-3">
            <code className="min-w-0 flex-1 truncate font-[family-name:var(--font-space-mono)] text-sm">
              {mint.token}
            </code>
            <CopyButton value={mint.token} label="token" />
          </div>

          {command && (
            <>
              <p className="text-sm text-[var(--ink-muted)]">
                <span className="font-medium">Claude Code.</span> Run this in your terminal,
                then ask Claude to call <code>whoami</code>:
              </p>
              <div className="flex items-center gap-3">
                <code className="min-w-0 flex-1 overflow-x-auto whitespace-pre font-[family-name:var(--font-space-mono)] text-xs">
                  {command}
                </code>
                <CopyButton value={command} label="setup command" />
              </div>
            </>
          )}

          {url && (
            <>
              <p className="text-sm text-[var(--ink-muted)]">
                <span className="font-medium">Claude Desktop.</span> Settings → Connectors →
                Add custom connector, and paste this as the URL:
              </p>
              <div className="flex items-center gap-3">
                <code className="min-w-0 flex-1 overflow-x-auto whitespace-pre font-[family-name:var(--font-space-mono)] text-xs">
                  {url}
                </code>
                <CopyButton value={url} label="connector URL" />
              </div>
              <p className="text-xs text-[var(--ink-muted)]">
                This URL has your token inside it, because the connector has nowhere else to
                put one. It is as sensitive as the token itself.
              </p>
            </>
          )}

          <p className="text-xs text-[var(--ink-muted)]">
            This token acts as you: anything done with it is filed under your name and your
            company. Do not paste it anywhere shared.
          </p>
        </div>
      ) : (
        <form action={mintAction}>
          <button
            type="submit"
            disabled={minting}
            className="rounded px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
            style={{ background: 'var(--navy)' }}
          >
            {minting ? 'Creating…' : 'Create a token'}
          </button>
        </form>
      )}

      {tokens.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="font-[family-name:var(--font-space-mono)] text-xs uppercase tracking-wide text-[var(--ink-muted)]">
            Your tokens
          </h3>
          <ul className="flex flex-col divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
            {tokens.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-4 p-3">
                <div className="min-w-0">
                  <span className="block truncate text-sm">{t.label}</span>
                  <span className="block text-xs text-[var(--ink-muted)]">
                    Added {when(t.created_at)} · last used {when(t.last_used_at)}
                  </span>
                </div>
                <form action={revokeAction}>
                  <input type="hidden" name="token_id" value={t.id} />
                  <button
                    type="submit"
                    className="shrink-0 rounded border border-[var(--border)] px-3 py-1.5 text-sm hover:bg-[var(--surface-muted)]"
                  >
                    Revoke
                  </button>
                </form>
              </li>
            ))}
          </ul>
          <p className="text-xs text-[var(--ink-muted)]">
            A token you do not recognise should be revoked. It takes effect immediately.
          </p>
        </div>
      )}
    </section>
  )
}
