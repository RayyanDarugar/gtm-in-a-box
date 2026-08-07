import type { SupabaseClient } from '@supabase/supabase-js'
import type { WriteIdentity } from '@/lib/contribute/write'

/**
 * What every tool closes over. Built once per request, after the bearer token
 * has resolved to an identity — so a tool cannot exist without one.
 *
 * `db` is the service-role client and applies no RLS. Tools must therefore go
 * through lib/mcp/scope.ts or lib/retrieval/*, never a raw query.
 */
export type ToolContext = {
  db: SupabaseClient
  identity: WriteIdentity
  /**
   * Paths a tool changed, drained by the route after the handler returns.
   *
   * Collected rather than revalidated inline because `revalidatePath` is only
   * legal inside a request context and a read tool has no reason to touch the
   * cache at all — revalidating on every whoami would be waste, and calling it
   * where the store is missing throws.
   */
  revalidate: Set<string>
}

/** Tools return JSON as text. Throwing is how failure is signalled — a
 *  success-shaped payload with an embedded error field gets skimmed past. */
export function json(value: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value) }] }
}
