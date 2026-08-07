import { config } from 'dotenv'
config({ path: '.env.local' })

import { createServiceClient } from '@/lib/supabase/service'
import { generateApiToken } from '@/lib/mcp/token'

/**
 * Mints an MCP bearer token for a founder.
 *
 *   npm run mint-token -- someone@example.com "Claude Code"
 *
 * Deliberately calls the same generateApiToken the route verifies against, so
 * the prefix and hash algorithm cannot drift between minting and verification.
 */
async function main() {
  const [email, label] = process.argv.slice(2)
  if (!email || !label) {
    console.error('usage: npm run mint-token -- <email> "<label>"')
    process.exit(1)
  }

  const db = createServiceClient()
  const { data: profile, error: profileErr } = await db
    .from('profiles')
    .select('id, full_name')
    .eq('email', email)
    .maybeSingle()
  if (profileErr) {
    console.error(`Could not look up ${email}: ${profileErr.message}`)
    process.exit(1)
  }
  if (!profile) {
    console.error(`No profile with email ${email}. They need to sign up first.`)
    process.exit(1)
  }

  const { token, hash } = generateApiToken()
  const { error } = await db
    .from('api_tokens')
    .insert({ profile_id: profile.id, token_hash: hash, label })
  if (error) {
    console.error(`Could not mint the token: ${error.message}`)
    process.exit(1)
  }

  console.log(`\nToken for ${email} (${label}):\n`)
  console.log(`  ${token}\n`)
  console.log('Shown once — it is stored only as a hash and cannot be recovered.')
  console.log('It acts as this person: anyone holding it contributes as them.')
  console.log('To revoke, delete their row from api_tokens.\n')
}

main()
