import { createServerClient } from '@/lib/supabase/server'
import { IngestPanel } from '@/components/IngestPanel'
import { deleteContextDoc } from '@/app/(app)/contribute/context/actions'

/**
 * How much of a filed document to show in the list below, in characters.
 *
 * A preview, not a byte/character count: the reason a founder opens this
 * list at all is to judge whether a document is still the right one — a
 * number like "42,318 characters" says nothing about that, but the opening
 * lines of the document itself usually do. There is also no cheaper way to
 * get a count: PostgREST (the only way this app talks to Postgres) can only
 * expose `char_length` as a "computed field" — a new SQL function registered
 * on the table — which is a schema change, and this task is explicitly
 * no-migration. A short preview needs no such function; it's a slice of the
 * text already returned by the same select.
 */
const PREVIEW_CHARS = 220

type ContextDoc = {
  id: string
  label: string | null
  created_at: string
  preview: string
  truncated: boolean
}

export default async function ContributeContextPage() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()

  // Degrades rather than throws, same posture as the playbook and tools
  // tabs' own queries: a founder must still be able to file context even if
  // the list of what's already there can't be loaded right now.
  let docs: ContextDoc[] = []
  let docsFailed = false
  if (user) {
    try {
      const { data: profile } = await supabase
        .from('profiles')
        .select('org_id')
        .eq('id', user.id)
        .maybeSingle()
      if (!profile) throw new Error('no profile for signed-in user')

      const { data, error } = await supabase
        .from('org_context_docs')
        .select('id, label, created_at, extracted_text')
        .eq('org_id', profile.org_id)
        .order('created_at', { ascending: false })
      if (error) throw error

      docs = (data ?? []).map((d) => {
        const text = (d.extracted_text as string | null) ?? ''
        return {
          id: d.id as string,
          label: d.label as string | null,
          created_at: d.created_at as string,
          preview: text.slice(0, PREVIEW_CHARS),
          truncated: text.length > PREVIEW_CHARS,
        }
      })
    } catch (err) {
      console.error('ContributeContextPage: could not load filed context', err)
      docsFailed = true
    }
  }

  // A plain `<form action>` (no useActionState — see the "Files" scope note
  // in this task's brief) must resolve to `void`, but deleteContextDoc
  // returns `ContextActionState` to keep discardDraft's shape. An inline
  // Server Action closes that gap: it's still `deleteContextDoc` doing the
  // ownership check and the verified delete, just called and its result
  // discarded, rather than a second copy of that logic living here.
  async function removeContextDoc(formData: FormData) {
    'use server'
    await deleteContextDoc({}, formData)
  }

  return (
    <section>
      <p className="mb-5 text-[var(--ink-muted)]">
        Company context is read on every brief, chat reply and suggestion — a positioning doc,
        pricing page, or strategy note, kept accurate, makes all three sharper.
      </p>

      {docsFailed && (
        <p className="mb-8 text-sm text-[var(--ink-muted)]">
          Could not load what&apos;s already filed right now. You can still add more below.
        </p>
      )}

      {!docsFailed && docs.length === 0 && (
        <p className="mb-8 text-[var(--ink-muted)]">
          Nothing filed yet. Whatever you add below is read on every brief, chat reply and
          suggestion from here on — it will show up in this list once it&apos;s saved, and you
          can remove it later if it turns out wrong or goes stale.
        </p>
      )}

      {!docsFailed && docs.length > 0 && (
        <ul className="mb-8 flex flex-col gap-3">
          {docs.map((d) => (
            <li
              key={d.id}
              className="rounded-lg border p-4"
              style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="block font-medium">{d.label ?? 'Untitled document'}</span>
                  <span className="mt-1 block font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
                    Added {new Date(d.created_at).toLocaleDateString()}
                  </span>
                </div>
                {/* Two-step control, not a single click: removal is
                    unrecoverable — the extracted text is the only copy this
                    app keeps. <details>/<summary> gives "reveal, then
                    confirm" without a modal library or client-side state. */}
                <details className="shrink-0 text-right">
                  <summary className="cursor-pointer list-none font-[family-name:var(--font-space-mono)] text-xs underline [&::-webkit-details-marker]:hidden">
                    Remove
                  </summary>
                  <form action={removeContextDoc} className="mt-2 flex flex-col items-end gap-1">
                    <input type="hidden" name="doc_id" value={d.id} />
                    <span className="max-w-[16rem] text-xs text-[var(--ink-muted)]">
                      This can&apos;t be undone — the extracted text is the only copy kept here.
                    </span>
                    <button
                      type="submit"
                      className="font-[family-name:var(--font-space-mono)] text-xs text-red-600 underline"
                    >
                      Confirm remove
                    </button>
                  </form>
                </details>
              </div>
              {d.preview && (
                <p className="mt-3 text-sm text-[var(--ink-muted)]">
                  {d.preview}
                  {d.truncated && '…'}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      <div
        className="rounded-lg border p-6"
        style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
      >
        <IngestPanel destination="context" />
      </div>
    </section>
  )
}
