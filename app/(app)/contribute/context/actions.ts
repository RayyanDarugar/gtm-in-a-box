'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'

/** Same generic message for "no such document" and "not yours" — see
 *  deleteContextDoc. Mirrors DRAFT_NOT_FOUND in app/(app)/contribute/actions.ts. */
const DOC_NOT_FOUND = 'Could not find that document.'

export type ContextActionState = {
  error?: string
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
 * Takes the same `(prevState, formData)` shape as discardDraft so it can be
 * wired into `useActionState` if a future caller wants pending/error state
 * inline; the row control on the context page itself calls this from a small
 * inline Server Action and discards the result, rendering as a plain
 * progressively-enhanced form instead.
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

    const { data: profile } = await supabase
      .from('profiles')
      .select('org_id')
      .eq('id', user.id)
      .maybeSingle()
    if (!profile) return { error: 'Your session expired. Sign in and try again.' }

    const { data: doc } = await supabase
      .from('org_context_docs')
      .select('id, org_id')
      .eq('id', docId)
      .maybeSingle()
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

  revalidatePath('/contribute/context')
  return {}
}
