'use client'

import { useState } from 'react'
import { usePathname } from 'next/navigation'
import { ChatPane, type Turn } from './ChatPane'

/** Wraps ChatPane with the chat id as state. On a brand-new chat the server
 *  assigns an id mid-stream, while the answer is still streaming into the DOM
 *  — `app/api/chat/route.ts` only persists the assistant row in the stream's
 *  `finally`, after streaming completes. A real navigation (`router.replace`)
 *  would swap the `[id]` route segment and remount ChatPane, so `turns` would
 *  re-initialise from a server render that only has the user's message,
 *  destroying the in-flight answer. So on a /chats/* route the URL is instead
 *  swapped shallowly with `history.replaceState` — same address bar, same
 *  tree, stream keeps writing into the state that's already mounted. On the
 *  dashboard the URL must not change at all; the conversation lives in this
 *  component's state until the user opens it full-screen. */
export function ChatScreen({
  initialChatId,
  initialTurns,
}: {
  initialChatId: string | null
  initialTurns: Turn[]
}) {
  const [chatId, setChatId] = useState<string | null>(initialChatId)
  const pathname = usePathname()

  return (
    <div className="h-[calc(100vh-8rem)]">
      <ChatPane
        chatId={chatId}
        onChatId={(id) => {
          if (id === chatId) return
          setChatId(id)
          // Keyed on the id actually in state, not the id the page loaded
          // with — the server can reject a stale/deleted chat id (route.ts)
          // and mint a fresh one, and the URL needs to follow that new id
          // too, not just the very first assignment.
          if (pathname.startsWith('/chats/')) {
            window.history.replaceState(null, '', `/chats/${id}`)
          }
        }}
        initialTurns={initialTurns}
      />
    </div>
  )
}
