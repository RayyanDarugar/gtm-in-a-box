import { createClient } from '@supabase/supabase-js'

/**
 * Service-role client. Bypasses RLS.
 * Used by the importer (Node CLI) and server-only admin paths.
 * NEVER import this into a client component.
 */
export function createServiceClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!key || !url) {
    throw new Error(
      'createServiceClient requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY',
    )
  }
  return createClient(url, key, { auth: { persistSession: false } })
}
