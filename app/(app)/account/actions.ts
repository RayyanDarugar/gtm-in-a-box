'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'
import { generateApiToken } from '@/lib/mcp/token'

export type MintState = {
  error?: string
  /** The plaintext token, returned exactly once. Never stored, never re-readable. */
  token?: string
}

/**
 * Mints an MCP token for the signed-in founder.
 *
 * Uses the request-scoped client so the `own_api_tokens_insert` policy does the
 * scoping — unlike the MCP tools, there is a real session here, so RLS is
 * available and hand-written filters are not needed.
 *
 * Calls the same generateApiToken the MCP route verifies against, so the prefix
 * and hash algorithm cannot drift between minting and verification.
 */
export async function mintApiToken(_prev: MintState, formData: FormData): Promise<MintState> {
  const rawLabel = String(formData.get('label') ?? '').trim()
  const label = rawLabel.length > 0 ? rawLabel.slice(0, 60) : 'Claude'

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Your session expired. Sign in and try again.' }

  const { token, hash } = generateApiToken()
  const { error } = await supabase
    .from('api_tokens')
    .insert({ profile_id: user.id, token_hash: hash, label })
  if (error) return { error: 'Could not create a token. Try again.' }

  // Deliberately NOT revalidating: re-rendering the page would clear the
  // freshly revealed token out from under someone mid-copy, and the token is
  // unrecoverable. The new row showing up in the list can wait for the next
  // navigation — the list is a convenience, this value is the payload.
  return { token }
}

export type RevokeState = { error?: string; ok?: string }

/**
 * Revocation is deleting the row — there is no flag to forget to check, and it
 * takes effect immediately because verification hashes and looks up on every
 * request.
 */
export async function revokeApiToken(
  _prev: RevokeState,
  formData: FormData,
): Promise<RevokeState> {
  const id = String(formData.get('token_id') ?? '').trim()
  if (!id) return { error: 'Could not find that token.' }

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Your session expired. Sign in and try again.' }

  // `.select('id')` and a length check, not just an error check: a DELETE
  // matching no permitted row is a success with zero rows affected, so a bare
  // delete would report a revocation that never happened. The policy scopes
  // this to the caller; the explicit profile_id filter is defence in depth.
  const { data, error } = await supabase
    .from('api_tokens')
    .delete()
    .eq('id', id)
    .eq('profile_id', user.id)
    .select('id')
  if (error) return { error: 'Could not revoke that token. Try again.' }
  if (!data || data.length === 0) return { error: 'Could not find that token.' }

  // Safe to revalidate here — unlike minting, there is nothing on screen to lose.
  revalidatePath('/account')
  return { ok: 'Revoked. Any Claude session using it will stop working immediately.' }
}
