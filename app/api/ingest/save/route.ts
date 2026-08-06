import { NextResponse } from 'next/server'
import { deleteOrphanedPlaybook, resolveContributorId } from '@/lib/contribute/contributor'
import { createServerClient } from '@/lib/supabase/server'
import { candidatesSchema } from '@/lib/ingest/schema'
import { sanitizeCandidates } from '@/lib/ingest/sanitize'
import { candidateToRow } from '@/lib/ingest/to-row'
import { getJtbdList } from '@/lib/retrieval/jtbd'

/**
 * Persists candidates the founder chose to keep. Every row candidateToRow
 * produces is needs_review, unconditionally — an ingested row is never born
 * published, see the comment on candidateToRow itself for why.
 *
 * Reachable independently of /api/ingest/extract, so nothing here trusts the
 * body: the candidates are re-parsed with candidatesSchema and re-run
 * through sanitizeCandidates against the real catalog, exactly as extract
 * does. jtbd_id, contributor_id, company_slug, and created_by are all
 * resolved server-side from the signed-in user's own session — never taken
 * from the request — so this cannot write a playbook into another org or
 * attribute one to another user.
 */
export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const { data: profile } = await supabase
    .from('profiles')
    .select('org_id, full_name, email')
    .eq('id', user.id)
    .maybeSingle()
  if (!profile) return NextResponse.json({ error: 'No profile' }, { status: 401 })

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Malformed request body.' }, { status: 400 })
  }

  const parsed = candidatesSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Candidates failed validation.', issues: parsed.error.issues },
      { status: 400 },
    )
  }

  const jtbds = await getJtbdList(supabase)
  const candidates = sanitizeCandidates(parsed.data.candidates, jtbds.map((j) => j.slug))
  const jtbdIdBySlug = new Map(jtbds.map((j) => [j.slug, j.id]))

  const { data: org } = await supabase
    .from('orgs').select('slug').eq('id', profile.org_id).maybeSingle()

  // company_slug is a foreign key into the imported companies directory — a
  // founder's own org slug is provisioned independently at sign-up and
  // essentially never matches a row there. Mirrors submitPlaybook.
  let companySlug: string | null = null
  if (org?.slug) {
    const { data: company } = await supabase
      .from('companies').select('slug').eq('slug', org.slug).maybeSingle()
    companySlug = (company?.slug as string | undefined) ?? null
  }

  const trimmedName = (profile.full_name as string | null)?.trim()
  const displayName = trimmedName && trimmedName.length > 0 ? trimmedName : (profile.email as string)
  const contributorId = await resolveContributorId(supabase, user.id, displayName, user.email ?? null)

  let saved = 0
  for (const candidate of candidates) {
    const jtbdId = jtbdIdBySlug.get(candidate.jtbd_slug)
    // sanitizeCandidates already filtered to slugs present in this same
    // catalog fetch, so this is defensive rather than expected to trigger.
    if (!jtbdId) continue

    const prepared = candidateToRow(candidate, jtbdId, contributorId, companySlug, user.id)

    const { data: inserted, error: insertErr } = await supabase
      .from('playbooks')
      .insert(prepared.row)
      .select('id')
      .single()
    if (insertErr || !inserted) {
      console.error('ingest save: playbook insert failed', {
        jtbdSlug: candidate.jtbd_slug,
        error: insertErr,
      })
      continue
    }
    const playbookId = inserted.id as string

    // Mirrors submitPlaybook: the playbook row is live the moment it lands,
    // and there is no owner-facing repair path, so a failed child insert
    // rolls back the parent rather than leaving a half-written row behind.
    // deleteOrphanedPlaybook — not a bare .delete() — because under RLS a
    // DELETE matching no row the caller may delete returns success with zero
    // rows affected rather than an error, so the rollback itself must be
    // verified or a failed one is indistinguishable from a successful one.
    let childError: unknown = null
    if (prepared.motions.length) {
      const { error } = await supabase
        .from('playbook_motions')
        .insert(prepared.motions.map((m) => ({ playbook_id: playbookId, motion_slug: m })))
      if (error) childError = error
    }
    if (!childError && prepared.assets.length) {
      const { error } = await supabase
        .from('assets')
        .insert(prepared.assets.map((a) => ({ playbook_id: playbookId, ...a })))
      if (error) childError = error
    }

    if (childError) {
      console.error('ingest save: motions/assets insert failed', {
        playbookId,
        jtbdSlug: candidate.jtbd_slug,
        error: childError,
      })
      const rollback = await deleteOrphanedPlaybook(supabase, playbookId)
      if (!rollback.removed) {
        console.error('ingest save: rollback did not remove the orphaned playbook', {
          playbookId,
          jtbdSlug: candidate.jtbd_slug,
        })
      }
      continue
    }

    saved += 1
  }

  return NextResponse.json({ saved })
}
