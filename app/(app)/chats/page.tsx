import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { ScopeToggle } from '@/components/ScopeToggle'
import { resolveScope } from '@/lib/view-scope'

export default async function ChatsPage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string }>
}) {
  const scope = resolveScope((await searchParams).scope)
  const supabase = await createServerClient()

  const { data: { user } } = await supabase.auth.getUser()

  let query = supabase
    .from('chats')
    .select('id, title, created_at')
    .order('created_at', { ascending: false })
  if (scope === 'mine' && user) query = query.eq('created_by', user.id)

  const { data: chats, error } = await query

  return (
    <main className="mx-auto max-w-3xl p-8">
      <header className="mb-8 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-5xl font-semibold">Chats</h1>
          <p className="mt-3 text-[var(--ink-muted)]">
            Every question the company has asked the hive, and what it answered.
          </p>
        </div>
        <Link href="/chats/new" className="text-sm underline">New chat →</Link>
      </header>

      <div className="mb-6">
        <ScopeToggle basePath="/chats" scope={scope} />
      </div>

      {error && (
        <p className="text-[var(--ink-muted)]">Could not load your chats right now.</p>
      )}

      {!error && (chats ?? []).length === 0 && (
        <p className="text-[var(--ink-muted)]">
          {scope === 'mine'
            ? 'You have not started a chat yet. Ask something from any screen using the chat button.'
            : 'No chats yet. Ask something from any screen using the chat button.'}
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
