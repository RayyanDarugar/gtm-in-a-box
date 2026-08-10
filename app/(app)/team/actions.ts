'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'
import { parseCompanySettings } from '@/lib/org-profile'
import { submittedValues, type FormValues } from '@/lib/form-values'

export type CompanySettingsState = { error?: string; ok?: string; values?: FormValues } | null

/** Same generic message for "no such document" and "not yours" — see
 *  deleteContextDoc. Mirrors DRAFT_NOT_FOUND in app/(app)/contribute/actions.ts. */
const DOC_NOT_FOUND = 'Could not find that document.'

export type ContextActionState = {
  error?: string
}

/**
 * Any signed-in member of the org can call this — there is no admin role yet
 * (see `own_org_update` in schema.sql, which is not gated on the caller).
 * Small lean teams share one workspace profile; whoever notices it is stale
 * fixes it.
 */
export async function updateCompany(
  _prev: CompanySettingsState,
  formData: FormData,
): Promise<CompanySettingsState> {
  const values = submittedValues(formData)
  const parsed = parseCompanySettings(formData)

  if (!parsed.name) {
    return { error: 'Give your company a name.', values }
  }

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Your session expired. Sign in and try again.', values }

  const { data: profile } = await supabase
    .from('profiles')
    .select('org_id')
    .eq('id', user.id)
    .maybeSingle()
  if (!profile) return { error: 'Your session expired. Sign in and try again.', values }

  const { error } = await supabase
    .from('orgs')
    .update(parsed)
    .eq('id', profile.org_id)
  // A raw Postgres message means nothing to a founder and can name internals.
  if (error) return { error: 'Could not save your changes. Try again.', values }

  revalidatePath('/team')
  // The sidebar shows the workspace name outside of /team itself.
  revalidatePath('/', 'layout')
  return { ok: 'Saved.' }
}

/**
 * Deletes a filed company context document outright. There is no undo: the
 * extracted text is the only copy the app keeps — the original file was
 * never stored — and re-adding it means finding the source document again.
 *
 * own_docs ('for all', see supabase/schema.sql) already lets the
 * request-scoped client delete any row in its own org, so the read-then-check
 * right below is defence in depth on top of RLS, not what makes the delete
 * reachable at all — same posture the draft pages take. It is also what lets
 * a document that does not exist and one that exists but belongs to another
 * org return the exact same error, mirroring discardDraft
 * (app/(app)/contribute/actions.ts): this action never confirms which case
 * it is.
 *
 * Takes the same `(prevState, formData)` shape as discardDraft, and for the
 * same reason: `ContextDocRemoveButton` (components/ContextDocRemoveButton.tsx)
 * wires this straight into `useActionState`, the same way DiscardButton wires
 * up discardDraft, so the row control can show pending state and this
 * action's own error text instead of going silent while it runs or on the
 * one failure mode that matters most here — data that didn't actually go away.
 */
export async function deleteContextDoc(
  _prev: ContextActionState,
  formData: FormData,
): Promise<ContextActionState> {
  const docId = String(formData.get('doc_id') ?? '').trim()
  if (!docId) return { error: DOC_NOT_FOUND }

  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Your session expired. Sign in and try again.' }

    // Both lookups below log their own `error` rather than only checking
    // `data`: without it, a transient failure reading either table renders
    // identically to a genuinely missing row — "Your session expired" or
    // DOC_NOT_FOUND — with nothing in the server log to tell the two apart.
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('org_id')
      .eq('id', user.id)
      .maybeSingle()
    if (profileError) {
      console.error('deleteContextDoc: profile lookup failed', { docId, error: profileError })
    }
    if (!profile) return { error: 'Your session expired. Sign in and try again.' }

    const { data: doc, error: docError } = await supabase
      .from('org_context_docs')
      .select('id, org_id')
      .eq('id', docId)
      .maybeSingle()
    if (docError) {
      console.error('deleteContextDoc: document lookup failed', { docId, error: docError })
    }
    if (!doc || doc.org_id !== profile.org_id) {
      return { error: DOC_NOT_FOUND }
    }

    // Verified rather than merely awaited, same reasoning as discardDraft and
    // deleteOrphanedPlaybook (lib/contribute/contributor.ts): under RLS a
    // DELETE matching no permitted row returns success with zero rows
    // affected, not an error — a bare `.delete()` here would report success
    // for a document that is still there, and every brief, chat turn and
    // suggestions refresh would keep reading it while the founder believed
    // it was gone.
    const { data: removed, error } = await supabase
      .from('org_context_docs')
      .delete()
      .eq('id', docId)
      .select('id')
    if (error || removed?.length !== 1) {
      if (error) console.error('deleteContextDoc: delete failed', { docId, error })
      return { error: 'Could not remove that document. Try again.' }
    }
  } catch (error) {
    console.error('deleteContextDoc: unexpected failure', { docId, error })
    return { error: 'Could not remove that document. Try again.' }
  }

  revalidatePath('/team')
  return {}
}
