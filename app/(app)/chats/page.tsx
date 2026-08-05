import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'

export default async function ChatsPage() {
  const supabase = await createServerClient()

  const { data: chats, error } = await supabase
    .from('chats')
    .select('id, title, created_at')
    .order('created_at', { ascending: false })

  return (
    <main className="mx-auto max-w-3xl p-8">
      <header className="mb-8 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-5xl font-semibold">Chats</h1>
          <p className="mt-3 text-[var(--ink-muted)]">
            Every question you have asked the hive, and what it answered.
          </p>
        </div>
        <Link href="/chats/new" className="text-sm underline">New chat →</Link>
      </header>

      {error && (
        <p className="text-[var(--ink-muted)]">Could not load your chats right now.</p>
      )}

      {!error && (chats ?? []).length === 0 && (
        <p className="text-[var(--ink-muted)]">
          No chats yet. Ask something from any screen using the chat button.
        </p>
      )}

      <ul className="flex flex-col gap-2">
        {(chats ?? []).map((c) => (
          <li key={c.id}>
            <Link
              href={`/chats/${c.id}`}
              className="block rounded-lg border border-[var(--border)] p-4 hover:bg-[var(--surface-muted)]"
              style={{ background: 'var(--surface)' }}
            >
              <span className="block font-medium">{(c.title as string | null) ?? 'Untitled chat'}</span>
              <span className="mt-1 block font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
                {new Date(c.created_at as string).toLocaleDateString()}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  )
}
