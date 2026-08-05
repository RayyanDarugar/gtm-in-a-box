'use client'

import { useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import Link from 'next/link'
import { ChatPane } from './ChatPane'

export function ChatDrawer() {
  const pathname = usePathname()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [chatId, setChatId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Fires once per conversation, the moment /api/chat mints a chat id: the
  // layout's server tree re-runs so the new conversation appears in the
  // sidebar's Work list. This is a separate network request from the
  // in-flight /api/chat stream that ChatPane is reading, and ChatPane isn't
  // remounted by it (it keeps its position in the tree), so the refresh does
  // not interrupt or drop the streaming response.
  function handleChatId(id: string) {
    setChatId(id)
    router.refresh()
  }

  // Do not render the drawer on /chats routes; the full-screen page is the chat
  if (pathname.startsWith('/chats')) {
    return null
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-6 right-6 z-40 rounded-full px-5 py-3 text-sm font-medium text-white shadow-lg"
        style={{ background: 'var(--navy)' }}
      >
        Ask the hive
      </button>
    )
  }

  return (
    <aside className="fixed bottom-0 right-0 top-0 z-50 flex w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--surface)] shadow-2xl">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2">
        {/* The drawer and the full screen address the same conversation, so
            opening it full-screen continues rather than restarts. */}
        {busy ? (
          <span className="text-sm text-[var(--ink-muted)]">Answering…</span>
        ) : (
          <Link
            href={chatId ? `/chats/${chatId}` : '/chats'}
            className="text-sm underline"
          >
            Open full screen ↗
          </Link>
        )}
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close chat"
          className="rounded px-2 py-1 text-sm text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]"
        >
          ✕
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <ChatPane chatId={chatId} onChatId={handleChatId} onBusyChange={setBusy} />
      </div>
    </aside>
  )
}
