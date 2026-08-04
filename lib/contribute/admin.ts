/**
 * Owner gate for approving category proposals.
 * Fails CLOSED: an unset or empty allowlist denies everyone, so a
 * misconfigured deploy cannot silently hand approval rights to all users.
 */
export function isAdmin(email: string | null | undefined): boolean {
  if (!email) return false
  const raw = process.env.ADMIN_EMAILS
  if (!raw || !raw.trim()) return false
  const allowed = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
  if (allowed.length === 0) return false
  return allowed.includes(email.trim().toLowerCase())
}
