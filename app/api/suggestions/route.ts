import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { getAnthropicClient, suggestionsRequestParams } from '@/lib/anthropic'
import { buildSuggestionsRequest, suggestionsSchema } from '@/lib/prompts/suggestions'
import { profileHash } from '@/lib/prompts/brief'
import { PROMPT_VERSION } from '@/lib/prompts/model'
import { suggestionsCacheUsable } from '@/lib/prompts/cache'
import { getJtbdList } from '@/lib/retrieval/jtbd'
import { rankCandidates } from '@/lib/retrieval/suggest'
import type { Org } from '@/lib/types'

export const maxDuration = 300

export async function GET(request: Request) {
  const force = new URL(request.url).searchParams.get('regenerate') === '1'

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const { data: profile } = await supabase
    .from('profiles').select('org_id').eq('id', user.id).single()
  if (!profile) return NextResponse.json({ error: 'No profile' }, { status: 401 })

  const { data: org } = await supabase
    .from('orgs').select('*').eq('id', profile.org_id).single<Org>()
  if (!org) return NextResponse.json({ error: 'No workspace' }, { status: 404 })

  // Everything through rankCandidates can throw (a PostgREST error inside
  // getJtbdList, a transient connection error) — catch it all here so every
  // failure path still returns JSON instead of Next's non-JSON 500.
  let pHash: string
  let candidates: ReturnType<typeof rankCandidates>
  try {
    const { data: docs } = await supabase
      .from('org_context_docs').select('extracted_text').eq('org_id', org.id)
    pHash = profileHash(org, (docs ?? []).map((d) => d.extracted_text as string))

    if (!force) {
      const { data: cached } = await supabase
        .from('suggestions')
        .select('content, profile_hash, prompt_version')
        .eq('org_id', org.id)
        .maybeSingle()
      if (suggestionsCacheUsable({ cached, profileHash: pHash, promptVersion: PROMPT_VERSION })) {
        return NextResponse.json({ suggestions: cached!.content, cached: true })
      }
    }

    const jtbds = await getJtbdList(supabase)
    candidates = rankCandidates(jtbds, org)
  } catch {
    return NextResponse.json({ error: 'Could not load suggestions.' }, { status: 500 })
  }

  if (candidates.length === 0) {
    return NextResponse.json({ suggestions: { suggestions: [] }, cached: false })
  }

  let parsedJson: unknown
  try {
    const req = buildSuggestionsRequest(candidates, org)
    const msg = await getAnthropicClient({
      feature: 'suggestions',
      surface: 'web',
      orgId: org.id,
    })
      .messages.stream(suggestionsRequestParams(req))
      .finalMessage()

    if (msg.stop_reason === 'refusal') {
      return NextResponse.json({ error: 'The model declined this request.' }, { status: 422 })
    }
    if (msg.stop_reason === 'max_tokens') {
      return NextResponse.json({ error: 'Suggestions were truncated. Try again.' }, { status: 502 })
    }
    const block = msg.content.find((b) => b.type === 'text')
    if (!block || block.type !== 'text') {
      return NextResponse.json({ error: 'No suggestions returned.' }, { status: 502 })
    }
    parsedJson = JSON.parse(block.text)
  } catch {
    return NextResponse.json({ error: 'Could not generate suggestions.' }, { status: 502 })
  }

  const parsed = suggestionsSchema.safeParse(parsedJson)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Suggestions failed validation.' }, { status: 502 })
  }

  // Drop anything the model invented that is not on the shortlist.
  const allowed = new Set(candidates.map((c) => c.slug))
  const clean = {
    suggestions: parsed.data.suggestions.filter((s) => allowed.has(s.jtbd_slug)),
  }

  // An empty result is likely the model inventing slugs the post-filter then
  // dropped — a transient miss, not a durable fact about this org. Caching it
  // would hide the "Start here" section until the org profile next changes.
  if (clean.suggestions.length === 0) {
    return NextResponse.json({ suggestions: clean, cached: false })
  }

  await supabase.from('suggestions').upsert(
    {
      org_id: org.id,
      content: clean,
      profile_hash: pHash,
      prompt_version: PROMPT_VERSION,
      created_at: new Date().toISOString(),
    },
    { onConflict: 'org_id' },
  )

  return NextResponse.json({ suggestions: clean, cached: false })
}
