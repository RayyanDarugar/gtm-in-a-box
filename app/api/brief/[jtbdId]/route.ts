import { NextResponse } from 'next/server'
import type Anthropic from '@anthropic-ai/sdk'
import { createServerClient } from '@/lib/supabase/server'
import { getAnthropicClient, briefRequestParams } from '@/lib/anthropic'
import { buildBriefRequest, corpusHash, profileHash } from '@/lib/prompts/brief'
import { briefSchema, parseCachedBrief } from '@/lib/prompts/schemas'
import { sanitizeBriefCitations } from '@/lib/prompts/sanitize'
import { MODEL, PROMPT_VERSION } from '@/lib/prompts/model'
import { briefCacheDecision } from '@/lib/prompts/cache'
import { getPlaybooksForJtbd, PUBLISHED_JTBD_FILTER } from '@/lib/retrieval/jtbd'
import type { Jtbd, Org, PlaybookWithRelations } from '@/lib/types'

// Cold generation has measured 72s; the default serverless timeout is well
// under that.
export const maxDuration = 300

export async function POST(
  request: Request,
  { params }: { params: Promise<{ jtbdId: string }> },
) {
  const { jtbdId } = await params
  const force = new URL(request.url).searchParams.get('regenerate') === '1'

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const { data: profile } = await supabase
    .from('profiles').select('org_id').eq('id', user.id).single()
  if (!profile) return NextResponse.json({ error: 'No profile' }, { status: 401 })

  const { data: org } = await supabase
    .from('orgs').select('*').eq('id', profile.org_id).single<Org>()
  const { data: jtbd } = await supabase
    .from('jtbd').select('*').eq('id', jtbdId).eq('status', PUBLISHED_JTBD_FILTER).single<Jtbd>()
  if (!org || !jtbd) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // Everything through buildBriefRequest can throw (a transient PostgREST
  // error, or a nullable org.target_motions dereference) — catch it all
  // here so every failure path still returns JSON instead of Next's
  // non-JSON 500, which BriefPanel's res.json() would then choke on.
  let playbooks: PlaybookWithRelations[]
  let cHash: string
  let contextDocs: string[]
  let pHash: string
  let request_: ReturnType<typeof buildBriefRequest>
  try {
    playbooks = await getPlaybooksForJtbd(supabase, jtbdId)
    cHash = corpusHash(jtbd, playbooks)

    const { data: docs } = await supabase
      .from('org_context_docs').select('extracted_text').eq('org_id', org.id)
    contextDocs = (docs ?? []).map((d) => d.extracted_text as string)
    pHash = profileHash(org, contextDocs)

    if (!force) {
      const { data: cached } = await supabase
        .from('briefs')
        .select('content, corpus_hash, profile_hash, prompt_version')
        .eq('org_id', org.id)
        .eq('jtbd_id', jtbdId)
        .maybeSingle()
      const decision = briefCacheDecision({
        cached,
        corpusHash: cHash,
        profileHash: pHash,
        promptVersion: PROMPT_VERSION,
      })
      if (decision !== 'regenerate') {
        const cachedBrief = parseCachedBrief(cached?.content)
        if (cachedBrief) {
          return NextResponse.json({
            brief: cachedBrief,
            cached: true,
            stale: decision === 'serve-stale',
          })
        }
        // Cached content no longer matches the current shape — fall through
        // and regenerate rather than handing BriefPanel something its
        // unguarded `.map` was never built to survive.
      }
    }

    request_ = buildBriefRequest({ jtbd, playbooks, org, contextDocs })
  } catch {
    return NextResponse.json(
      { error: 'Could not prepare the brief. Please try again.' },
      { status: 500 },
    )
  }

  let message: Anthropic.Message
  try {
    const stream = getAnthropicClient({
      feature: 'brief',
      surface: 'web',
      orgId: org.id,
    }).messages.stream(briefRequestParams(request_))
    message = await stream.finalMessage()
  } catch (err) {
    console.error('brief generation: model call failed', err)
    return NextResponse.json(
      { error: 'The model is unavailable right now. Try again in a moment.' },
      { status: 502 },
    )
  }

  if (message.stop_reason === 'refusal') {
    return NextResponse.json({ error: 'The model declined this request.' }, { status: 422 })
  }

  if (message.stop_reason === 'max_tokens') {
    return NextResponse.json(
      { error: 'The brief was cut off before it finished. Try again.' },
      { status: 502 },
    )
  }

  const textBlock = message.content.find((b) => b.type === 'text')
  if (!textBlock || textBlock.type !== 'text') {
    return NextResponse.json({ error: 'No brief returned.' }, { status: 502 })
  }

  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(textBlock.text)
  } catch (err) {
    console.error('brief generation: response was not valid JSON', err)
    return NextResponse.json(
      { error: 'The brief response was malformed. Try again.' },
      { status: 502 },
    )
  }

  const parsed = briefSchema.safeParse(parsedJson)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Brief failed validation.', issues: parsed.error.issues },
      { status: 502 },
    )
  }

  // Exactly what serializeCorpus injected — it filters to published, so
  // anything else was never in the model's context and cannot be a real
  // citation or a real person to name in who_to_talk_to.
  const injectedPlaybooks = playbooks.filter((p) => p.status === 'published')
  const injectedIds = injectedPlaybooks.map((p) => p.id)
  const injectedContributors = injectedPlaybooks
    .map((p) => p.contributor?.name)
    .filter((name): name is string => Boolean(name))
  const brief = sanitizeBriefCitations(parsed.data, {
    playbookIds: injectedIds,
    contributorNames: injectedContributors,
  })

  await supabase.from('briefs').upsert(
    {
      org_id: org.id,
      jtbd_id: jtbdId,
      content: brief,
      corpus_hash: cHash,
      profile_hash: pHash,
      model: MODEL,
      prompt_version: PROMPT_VERSION,
      created_at: new Date().toISOString(),
    },
    { onConflict: 'org_id,jtbd_id' },
  )

  return NextResponse.json({ brief, cached: false, stale: false })
}
