import { createServiceClient } from '@/lib/supabase/service'
import { hashApiToken } from './token'

/**
 * `profileId` is also the auth user id — profiles.id references auth.users(id)
 * — so it is what `preparePlaybook` receives as `createdBy`. One name for one
 * value, everywhere.
 */
export type WriteIdentity = {
  profileId: string
  orgId: string
  displayName: string
  email: string | null
}

/**
 * Bearer string to identity, or null.
 *
 * The service client is used because at this point no identity exists yet.
 * This is the only place in the auth path that touches it, and it reads no
 * user content — just a token hash and the profile it belongs to.
 */
export async function resolveIdentity(bearer: string | null): Promise<WriteIdentity | null> {
  if (!bearer?.startsWith('Bearer ')) return null
  const hash = hashApiToken(bearer.slice('Bearer '.length).trim())
  if (!hash) return null

  const db = createServiceClient()
  const { data: token } = await db
    .from('api_tokens')
    .select('id, profile_id')
    .eq('token_hash', hash)
    .maybeSingle()
  if (!token) return null

  const { data: profile } = await db
    .from('profiles')
    .select('id, org_id, full_name, email')
    .eq('id', token.profile_id as string)
    .maybeSingle()
  if (!profile) return null

  // Best-effort: a failed write here must never fail authentication. Not
  // awaited, and its rejection is swallowed rather than left unhandled.
  void db
    .from('api_tokens')
    .update({ last_used_at: new Date().toISOString() })
    .eq('id', token.id as string)
    .then(undefined, () => {})

  // Sign-up stores '' rather than null when the optional name is skipped, so
  // fall back on empty-after-trim and not merely on null — the same rule
  // submitPlaybook uses, or the contribution renders as "Unknown".
  const trimmed = (profile.full_name as string | null)?.trim()
  return {
    profileId: profile.id as string,
    orgId: profile.org_id as string,
    displayName: trimmed && trimmed.length > 0 ? trimmed : (profile.email as string),
    email: (profile.email as string | null) ?? null,
  }
}
