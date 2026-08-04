import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { isAdmin } from '@/lib/contribute/admin'
import { getProposals, PUBLISHED_JTBD_FILTER } from '@/lib/retrieval/jtbd'
import { UNCATEGORIZED_SLUG } from '@/lib/import/seed'
import {
  ProposalReviewCard,
  type ProposalView,
} from '@/components/ProposalReviewCard'

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-3xl p-8">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-5xl font-semibold">Category proposals</h1>
          <p className="mt-3 text-[var(--ink-muted)]">
            Categories founders asked for. Nothing here is visible in the library until
            you approve it.
          </p>
        </div>
        <Link href="/dashboard" className="text-sm underline">
          ← Back to the library
        </Link>
      </header>
      {children}
    </main>
  )
}

export default async function AdminProposalsPage() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data: profile } = await supabase
    .from('profiles').select('email').eq('id', user.id).maybeSingle()
  if (!profile) redirect('/sign-in')

  // Deliberately a rendered message, not a redirect: a silent bounce to
  // /dashboard makes a misconfigured ADMIN_EMAILS look like a broken link
  // rather than a permissions state. The real enforcement is in the actions.
  if (!isAdmin(profile.email as string)) {
    return (
      <Shell>
        <p className="text-[var(--ink-muted)]">This page is for the workspace owner.</p>
      </Shell>
    )
  }

  let proposals: ProposalView[]
  let categories: { id: string; title: string }[]
  try {
    // Read with the service client, not the request client. RLS on `jtbd`
    // only exposes a proposal to its own proposer (`proposed_by = auth.uid()`),
    // so the owner would otherwise see only the proposals they filed
    // themselves. Safe here — isAdmin has already passed.
    const admin = createServiceClient()

    const rows = await getProposals(admin)

    const proposerIds = [
      ...new Set(rows.map((r) => r.proposed_by).filter((id): id is string => Boolean(id))),
    ]
    const proposerById = new Map<string, string>()
    if (proposerIds.length) {
      const { data: people, error } = await admin
        .from('profiles').select('id, full_name, email').in('id', proposerIds)
      if (error) throw new Error(error.message)
      for (const p of people ?? []) {
        const name = (p.full_name as string | null)?.trim()
        proposerById.set(p.id as string, name && name.length ? name : (p.email as string))
      }
    }

    proposals = rows.map((r) => ({
      id: r.id,
      title: r.title,
      so_that: r.so_that,
      stage_group: r.stage_group,
      // The proposal form stores its "why doesn't an existing category cover
      // this?" answer in guide_md.
      rationale: r.guide_md,
      proposer: r.proposed_by ? (proposerById.get(r.proposed_by) ?? null) : null,
    }))

    // Merge targets: real published categories only. The uncategorized bucket
    // is hidden from the library, so merging into it would bury the playbooks.
    const { data: published, error: pubErr } = await admin
      .from('jtbd')
      .select('id, title')
      .eq('status', PUBLISHED_JTBD_FILTER)
      .neq('slug', UNCATEGORIZED_SLUG)
      .order('sort_order')
    if (pubErr) throw new Error(pubErr.message)
    categories = (published ?? []).map((c) => ({ id: c.id as string, title: c.title as string }))
  } catch {
    // getProposals and createServiceClient both throw. Unwrapped they would
    // surface as an unhandled HTML 500.
    return (
      <Shell>
        <p className="text-[var(--ink-muted)]">
          Could not load proposals right now. Try again in a moment.
        </p>
      </Shell>
    )
  }

  if (proposals.length === 0) {
    return (
      <Shell>
        <p className="text-[var(--ink-muted)]">
          No proposals waiting. New ones show up here as founders send them.
        </p>
      </Shell>
    )
  }

  return (
    <Shell>
      <div className="flex flex-col gap-6">
        {proposals.map((p) => (
          <ProposalReviewCard key={p.id} proposal={p} categories={categories} />
        ))}
      </div>
    </Shell>
  )
}
