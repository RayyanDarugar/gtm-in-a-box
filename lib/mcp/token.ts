import { createHash, randomBytes } from 'node:crypto'

/** Deliberately distinctive: verification rejects on this before touching the
 *  database, and secret scanners can grep for it. */
export const TOKEN_PREFIX = 'pbk_'

export function generateApiToken(): { token: string; hash: string } {
  const token = TOKEN_PREFIX + randomBytes(32).toString('base64url')
  return { token, hash: createHash('sha256').update(token).digest('hex') }
}

/**
 * Null for anything not shaped like one of our tokens, so a pasted Supabase
 * session JWT costs no database lookup at all.
 */
export function hashApiToken(token: string): string | null {
  if (!token.startsWith(TOKEN_PREFIX) || token.length <= TOKEN_PREFIX.length) return null
  return createHash('sha256').update(token).digest('hex')
}
