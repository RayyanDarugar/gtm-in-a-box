import { notFound } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { getChatWithMessages } from '@/lib/retrieval/shell'
import { ChatScreen } from '@/components/ChatScreen'
import type { Turn } from '@/lib/chat-turn'

export default async function ChatDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createServerClient()

  // "new" is a reserved slug for an unsaved conversation: the row is created by
  // the first message, so there is nothing to load.
  if (id === 'new') {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <h1 className="mb-6 text-3xl font-semibold">New chat</h1>
        <ChatScreen initialChatId={null} initialTurns={[]} />
      </main>
    )
  }

  let chat: { title: string | null; turns: Turn[] } | null
  try {
    chat = await getChatWithMessages(supabase, id)
  } catch {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <p className="text-[var(--ink-muted)]">Could not load this chat right now.</p>
      </main>
    )
  }
  if (!chat) notFound()

  return (
    <main className="mx-auto max-w-3xl p-8">
      <h1 className="mb-6 text-3xl font-semibold">{chat.title ?? 'Untitled chat'}</h1>
      <ChatScreen initialChatId={id} initialTurns={chat.turns} />
    </main>
  )
}
