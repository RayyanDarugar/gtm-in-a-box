import { createClient } from '@supabase/supabase-js'

/**
 * Service-role client. Bypasses RLS.
 * Used by the importer (Node CLI) and server-only admin paths.
 * NEVER import this into a client component.
 *
 * Note: We do not use `import 'server-only'` here because this function is called
 * by scripts/import.ts (Task 9), which runs under `tsx` outside Next.js. Instead,
 * we guard against browser execution at runtime.
 */
export function createServiceClient() {
  if (typeof window !== 'undefined') {
    throw new Error(
      'createServiceClient() must never run in the browser — it holds the service-role key.',
    )
  }
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!key || !url) {
    throw new Error(
      'createServiceClient requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY',
    )
  }
  return createClient(url, key, { auth: { persistSession: false } })
}
