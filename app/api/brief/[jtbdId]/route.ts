import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { getAnthropicClient, briefRequestParams } from '@/lib/anthropic'
import { buildBriefRequest, corpusHash } from '@/lib/prompts/brief'
import { briefSchema } from '@/lib/prompts/schemas'
import { MODEL } from '@/lib/prompts/model'
import { getPlaybooksForJtbd } from '@/lib/retrieval/jtbd'
import type { Jtbd, Org } from '@/lib/types'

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
    .from('jtbd').select('*').eq('id', jtbdId).single<Jtbd>()
  if (!org || !jtbd) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const playbooks = await getPlaybooksForJtbd(supabase, jtbdId)
  const hash = corpusHash(jtbd, playbooks)

  if (!force) {
    const { data: cached } = await supabase
      .from('briefs')
      .select('content, corpus_hash')
      .eq('org_id', org.id)
      .eq('jtbd_id', jtbdId)
      .maybeSingle()
    if (cached) {
      return NextResponse.json({
        brief: cached.content,
        cached: true,
        stale: cached.corpus_hash !== hash,
      })
    }
  }

  const { data: docs } = await supabase
    .from('org_context_docs').select('extracted_text').eq('org_id', org.id)

  const request_ = buildBriefRequest({
    jtbd,
    playbooks,
    org,
    contextDocs: (docs ?? []).map((d) => d.extracted_text as string),
  })

  const stream = getAnthropicClient().messages.stream(briefRequestParams(request_))
  const message = await stream.finalMessage()

  if (message.stop_reason === 'refusal') {
    return NextResponse.json({ error: 'The model declined this request.' }, { status: 422 })
  }

  const textBlock = message.content.find((b) => b.type === 'text')
  if (!textBlock || textBlock.type !== 'text') {
    return NextResponse.json({ error: 'No brief returned.' }, { status: 502 })
  }

  const parsed = briefSchema.safeParse(JSON.parse(textBlock.text))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Brief failed validation.', issues: parsed.error.issues },
      { status: 502 },
    )
  }

  await supabase.from('briefs').upsert(
    {
      org_id: org.id,
      jtbd_id: jtbdId,
      content: parsed.data,
      corpus_hash: hash,
      model: MODEL,
      created_at: new Date().toISOString(),
    },
    { onConflict: 'org_id,jtbd_id' },
  )

  return NextResponse.json({ brief: parsed.data, cached: false, stale: false })
}
