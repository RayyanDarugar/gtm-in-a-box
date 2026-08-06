/**
 * Whether an existing `contributors` row should have its email written.
 *
 * `contributors.email` is what the Hive directory renders as the "reach out
 * to them" link, but `resolveContributorId` never set it, so every row the
 * app created carries null. Rather than a one-off migration that could only
 * fix rows existing at the time, the value is backfilled the next time its
 * owner contributes — which is also the only moment we know their email.
 *
 * Never overwrites an email that is already there: an imported row's address
 * came from the source sheet and is more authoritative than the auth session,
 * which can differ if someone signs up with a second address.
 */
export function needsEmailBackfill(
  existing: { email: string | null },
  email: string | null,
): boolean {
  if (!email?.trim()) return false
  return !existing.email?.trim()
}
