'use client'

import { useState } from 'react'
import { CitedText } from './CitedText'
import type { Turn } from '@/lib/chat-turn'

export type { Turn }

export function ChatPane({
  chatId,
  onChatId,
  initialTurns = [],
  onBusyChange,
}: {
  chatId: string | null
  onChatId: (id: string) => void
  initialTurns?: Turn[]
  onBusyChange?: (busy: boolean) => void
}) {
  const [turns, setTurns] = useState<Turn[]>(initialTurns)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send(e: React.FormEvent) {
    e.preventDefault()
    const question = input.trim()
    if (!question || busy) return

    setInput('')
    setError(null)
    setBusy(true)
    onBusyChange?.(true)
    setTurns((t) => [
      ...t,
      { role: 'user', content: question, validIds: [], slugById: {} },
      { role: 'assistant', content: '', validIds: [], slugById: {} },
    ])

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId, question }),
      })

      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({ error: 'Something went wrong.' }))
        throw new Error(j.error ?? 'Something went wrong.')
      }

      const returned = res.headers.get('X-Chat-Id')
      if (returned && returned !== chatId) onChatId(returned)
      const pairs = (res.headers.get('X-Injected-Playbooks') ?? '')
        .split(',')
        .filter(Boolean)
        .map((pair) => {
          const [id, slug] = pair.split(':')
          return { id, slug }
        })
      const validIds = pairs.map(({ id }) => id)
      const slugById: Record<string, string> = {}
      for (const { id, slug } of pairs) {
        if (slug) slugById[id] = slug
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let acc = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        acc += decoder.decode(value, { stream: true })
        setTurns((t) => {
          const next = [...t]
          next[next.length - 1] = { role: 'assistant', content: acc, validIds, slugById }
          return next
        })
      }
      const tail = decoder.decode()
      if (tail) {
        acc += tail
        setTurns((t) => {
          const next = [...t]
          next[next.length - 1] = { role: 'assistant', content: acc, validIds, slugById }
          return next
        })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
      setTurns((t) => t.slice(0, -1))
    } finally {
      setBusy(false)
      onBusyChange?.(false)
    }
  }

  return (
    <section className="flex h-full flex-col rounded-lg border border-[var(--border)] bg-[var(--surface)]">
      <header className="border-b border-[var(--border)] p-4">
        <h2 className="font-semibold">Ask the hive</h2>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          Grounded in what people here have actually run. Answers cite their source.
        </p>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {turns.length === 0 && (
          <p className="text-sm text-[var(--ink-muted)]">
            Try: &ldquo;how do I build a target list for a dev tool?&rdquo;
          </p>
        )}
        {turns.map((t, i) => (
          <div
            key={i}
            className="rounded-lg p-3 text-sm"
            style={{
              background: t.role === 'user' ? 'var(--surface-muted)' : 'transparent',
            }}
          >
            <div className="mb-1 font-[family-name:var(--font-space-mono)] text-xs uppercase text-[var(--ink-muted)]">
              {t.role === 'user' ? 'You' : 'Hive'}
            </div>
            {t.role === 'assistant' ? (
              t.content ? (
                <CitedText text={t.content} validIds={t.validIds} slugById={t.slugById} />
              ) : (
                <span className="text-[var(--ink-muted)]">Reading the hive…</span>
              )
            ) : (
              <span className="whitespace-pre-wrap">{t.content}</span>
            )}
          </div>
        ))}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>

      <form onSubmit={send} className="border-t border-[var(--border)] p-3">
        <div className="flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about any GTM job…"
            className="flex-1 rounded border border-[var(--border)] p-2 text-sm"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="rounded px-4 text-sm font-medium text-white disabled:opacity-50"
            style={{ background: 'var(--navy)' }}
          >
            {busy ? '…' : 'Ask'}
          </button>
        </div>
      </form>
    </section>
  )
}
