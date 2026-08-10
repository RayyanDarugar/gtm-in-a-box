import { createServerClient } from '@/lib/supabase/server'
import { IngestPanel } from '@/components/IngestPanel'
import { ContextDocRemoveButton } from '@/components/ContextDocRemoveButton'

/**
 * How much of a filed document to show in the list below, in characters.
 *
 * A preview, not a byte/character count: the reason a founder opens this
 * list at all is to judge whether a document is still the right one — a
 * number like "42,318 characters" says nothing about that, but the opening
 * lines of the document itself usually do. A count would be no cheaper to
 * get, either way: PostgREST (the only way this app talks to Postgres) can
 * only expose something like `char_length` as a "computed field" — a new SQL
 * function registered on the table — which is a schema change. So the query
 * below fetches each row's full `extracted_text` regardless of which one this
 * section shows; only the slice below is ever sent to the client. That's
 * acceptable because the text itself is bounded — MAX_INPUT_CHARS caps one
 * upload at 120,000 characters and MAX_ORG_CONTEXT_CHARS caps an org's
 * running total at 300,000 (lib/ingest/extract-text.ts) — not because
 * fetching it is free.
 */
const PREVIEW_CHARS = 220

type ContextDoc = {
  id: string
  label: string | null
  created_at: string
  preview: string
  truncated: boolean
}

/**
 * Company context lives on /team, not under /contribute: these documents are
 * about the founder's own company and are read back only by their own
 * workspace's briefs, chats and suggestions. /contribute is where work is
 * offered to every other team in the portfolio, which is the opposite
 * direction, and filing a positioning doc there read as publishing it.
 *
 * Runs its own query rather than taking rows from the page: the org id is all
 * it needs, and keeping the fetch here is what lets a failure to load the
 * list degrade to a note above a still-usable upload form instead of taking
 * the members list and company profile down with it.
 */
export async function CompanyContextSection({ orgId }: { orgId: string }) {
  const supabase = await createServerClient()

  let docs: ContextDoc[] = []
  let docsFailed = false
  try {
    const { data, error } = await supabase
      .from('org_context_docs')
      .select('id, label, created_at, extracted_text')
      .eq('org_id', orgId)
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
    console.error('CompanyContextSection: could not load filed context', err)
    docsFailed = true
  }

  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold">Company context</h2>
      <p className="mt-2 text-[var(--ink-muted)]">
        Read on every brief, chat reply and suggestion your workspace generates — a positioning
        doc, pricing page, or strategy note, kept accurate, makes all three sharper. It stays
        yours: nothing filed here is shown to other teams.
      </p>

      {docsFailed && (
        <p className="mt-5 text-sm text-[var(--ink-muted)]">
          Could not load what&apos;s already filed right now. You can still add more below.
        </p>
      )}

      {!docsFailed && docs.length === 0 && (
        <p className="mt-5 text-[var(--ink-muted)]">
          Nothing filed yet. Whatever you add below will show up in this list once it&apos;s
          saved, and you can remove it later if it turns out wrong or goes stale.
        </p>
      )}

      {!docsFailed && docs.length > 0 && (
        <ul className="mt-5 flex flex-col gap-3">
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
                <ContextDocRemoveButton docId={d.id} label={d.label ?? 'Untitled document'} />
              </div>
              {d.preview && (
                <p className="mt-3 break-words text-sm text-[var(--ink-muted)]">
                  {d.preview}
                  {d.truncated && '…'}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      <h3 className="mb-1 mt-8 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
        File a document
      </h3>
      <p className="mb-5 text-[var(--ink-muted)]">
        Paste text or upload a PDF. It joins the list above once it&apos;s saved.
      </p>
      <div
        className="rounded-lg border p-6"
        style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
      >
        <IngestPanel destination="context" />
      </div>
    </section>
  )
}
