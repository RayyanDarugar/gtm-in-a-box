'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ChatPane, type Turn } from './ChatPane'

/** Wraps ChatPane with the chat id as state. On a brand-new chat the server
 *  assigns an id mid-stream; swapping the URL to it makes the conversation
 *  addressable and survives a reload. */
export function ChatScreen({
  initialChatId,
  initialTurns,
}: {
  initialChatId: string | null
  initialTurns: Turn[]
}) {
  const [chatId, setChatId] = useState<string | null>(initialChatId)
  const router = useRouter()

  return (
    <div className="h-[calc(100vh-8rem)]">
      <ChatPane
        chatId={chatId}
        onChatId={(id) => {
          setChatId(id)
          if (!initialChatId) router.replace(`/chats/${id}`)
        }}
        initialTurns={initialTurns}
      />
    </div>
  )
}
