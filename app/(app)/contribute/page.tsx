import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { getJtbdList, type JtbdSummary } from '@/lib/retrieval/jtbd'
import { PlaybookForm } from '@/components/PlaybookForm'
import { CategoryProposalForm } from '@/components/CategoryProposalForm'
import { IngestPanel } from '@/components/IngestPanel'

export default async function ContributePage() {
  const supabase = await createServerClient()

  // getJtbdList throws on any query error. An unwrapped call here would
  // surface as an unhandled HTML 500 — render a readable failure instead.
  let jtbds: JtbdSummary[]
  try {
    jtbds = await getJtbdList(supabase)
  } catch {
    return (
      <main className="mx-auto max-w-2xl p-8">
        <h1 className="text-5xl font-semibold">Contribute a playbook</h1>
        <p className="mt-8 text-[var(--ink-muted)]">
          Could not load the category list right now, so the form can&apos;t be filled in yet.
          Try again in a moment.
        </p>
        <Link href="/dashboard" className="mt-6 inline-block text-sm underline">
          ← Back to your library
        </Link>
      </main>
    )
  }

  const categories = jtbds.map((j) => ({ id: j.id, title: j.title }))
  const titleBySlug: Record<string, string> = {}
  for (const j of jtbds) titleBySlug[j.slug] = j.title

  return (
    <main className="mx-auto max-w-2xl p-8">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-5xl font-semibold">Contribute a playbook</h1>
          <p className="mt-3 text-[var(--ink-muted)]">
            Anything you have actually run. Three fields are required — the category, the
            one-sentence summary, and the story. The rest make it more useful to the next founder.
          </p>
        </div>
        <Link href="/dashboard" className="text-sm underline">
          ← Back to your library
        </Link>
      </header>

      <section className="mb-12">
        <h2 className="mb-1 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
          Have a transcript or a doc instead?
        </h2>
        <p className="mb-5 text-[var(--ink-muted)]">
          Upload it and we&apos;ll draft the playbook for you to check over, instead of you
          filling in the form below by hand.
        </p>
        <div
          className="rounded-lg border p-6"
          style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
        >
          <IngestPanel titleBySlug={titleBySlug} />
        </div>
      </section>

      <section
        className="rounded-lg border p-6"
        style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
      >
        <PlaybookForm categories={categories} />
      </section>

      <section className="mt-12">
        <h2 className="mb-1 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
          Propose a new category
        </h2>
        <p className="mb-5 text-[var(--ink-muted)]">
          Nothing in the library fits what you ran? Tell the owner what is missing.
        </p>
        <div
          className="rounded-lg border p-6"
          style={{ borderColor: 'var(--border)' }}
        >
          <CategoryProposalForm />
        </div>
      </section>
    </main>
  )
}
