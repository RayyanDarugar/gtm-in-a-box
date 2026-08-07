import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { getAnthropicClient, chatRequestParams, classifyRequestParams } from '@/lib/anthropic'
import { buildClassifyRequest, classifySchema, resolveClassification } from '@/lib/prompts/classify'
import { buildChatRequest, type ChatTurn } from '@/lib/prompts/chat'
import { getPlaybooksForJtbd, PUBLISHED_JTBD_FILTER } from '@/lib/retrieval/jtbd'
import { UNCATEGORIZED_SLUG } from '@/lib/import/seed'
import type { Jtbd, Org, PlaybookWithRelations } from '@/lib/types'

export const maxDuration = 300

export async function POST(request: Request) {
  let body: { chatId?: string; question?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Malformed request body.' }, { status: 400 })
  }

  const question = (body.question ?? '').trim()
  if (!question) {
    return NextResponse.json({ error: 'Ask a question first.' }, { status: 400 })
  }

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const { data: profile } = await supabase
    .from('profiles').select('org_id').eq('id', user.id).single()
  if (!profile) return NextResponse.json({ error: 'No profile' }, { status: 401 })

  const { data: org } = await supabase
    .from('orgs').select('*').eq('id', profile.org_id).single<Org>()
  if (!org) return NextResponse.json({ error: 'No workspace' }, { status: 404 })

  // One question, two model calls — classify then answer. A shared trace id is
  // what makes the dashboard bill them as a single chat turn rather than two
  // unrelated rows.
  const traceId = crypto.randomUUID()

  // ---- resolve or create the chat, scoped to this org ----
  let chatId = body.chatId ?? null
  if (chatId) {
    const { data: existing } = await supabase
      .from('chats').select('id').eq('id', chatId).eq('org_id', org.id).maybeSingle()
    if (!existing) chatId = null
  }
  if (!chatId) {
    const { data: created, error } = await supabase
      .from('chats')
      .insert({ org_id: org.id, title: question.slice(0, 80), created_by: user.id })
      .select('id')
      .single()
    if (error || !created) {
      return NextResponse.json({ error: 'Could not start a chat.' }, { status: 500 })
    }
    chatId = created.id as string
  }

  // Narrow once, here. `chatId` is `string | null` above, and TypeScript will not
  // carry the narrowing into the ReadableStream closure below — use this const
  // everywhere from now on.
  const resolvedChatId: string = chatId

  // Fetch the most recent 20 messages, then reverse into chronological order —
  // ordering ascending with a limit would keep the OLDEST 20 turns instead,
  // stranding the model on stale context for any chat longer than that.
  const { data: priorRows } = await supabase
    .from('messages')
    .select('role, content')
    .eq('chat_id', resolvedChatId)
    .order('created_at', { ascending: false })
    .limit(20)
  const history: ChatTurn[] = (priorRows ?? [])
    .reverse()
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content as string }))

  const { error: userMsgError } = await supabase
    .from('messages')
    .insert({ chat_id: resolvedChatId, role: 'user', content: question })
  if (userMsgError) {
    return NextResponse.json({ error: 'Could not save your message.' }, { status: 500 })
  }

  // ---- classify, then retrieve ----
  // Everything through buildChatRequest can throw (missing API key, a
  // PostgREST error in getPlaybooksForJtbd, a nullable org.target_motions
  // dereference) — catch it all here so every failure path still returns
  // JSON instead of Next's non-JSON 500.
  let matched: Jtbd[] = []
  let injectedIds: string[] = []
  let slugByPlaybookId: Record<string, string> = {}
  // Two clients rather than one: the calls carry different features and span
  // names, and the tag is baked into each client's default headers.
  let chatClient: ReturnType<typeof getAnthropicClient>
  let chatReq: ReturnType<typeof buildChatRequest>
  try {
    const { data: jtbdRows } = await supabase
      .from('jtbd')
      .select('*')
      .eq('status', PUBLISHED_JTBD_FILTER)
      .order('sort_order')
    const jtbds = ((jtbdRows ?? []) as Jtbd[]).filter((j) => j.slug !== UNCATEGORIZED_SLUG)

    chatClient = getAnthropicClient({
      feature: 'chat',
      surface: 'web',
      orgId: org.id,
      traceId,
      spanName: 'answer',
    })
    try {
      const cReq = buildClassifyRequest(jtbds, question)
      const cMsg = await getAnthropicClient({
        feature: 'classify',
        surface: 'web',
        orgId: org.id,
        traceId,
        spanName: 'classify',
      })
        .messages.stream(classifyRequestParams(cReq))
        .finalMessage()
      const cText = cMsg.content.find((b) => b.type === 'text')
      if (cText && cText.type === 'text') {
        const parsed = classifySchema.safeParse(JSON.parse(cText.text))
        if (parsed.success) matched = resolveClassification(parsed.data, jtbds)
      }
    } catch {
      // Classification is best-effort. An empty match produces an honest
      // "no hive coverage" answer rather than failing the whole request.
      matched = []
    }

    const sections: { jtbd: Jtbd; playbooks: PlaybookWithRelations[] }[] = []
    for (const j of matched) {
      sections.push({ jtbd: j, playbooks: await getPlaybooksForJtbd(supabase, j.id) })
    }
    injectedIds = sections.flatMap((s) => s.playbooks.map((p) => p.id))
    for (const s of sections) {
      for (const p of s.playbooks) {
        slugByPlaybookId[p.id] = s.jtbd.slug
      }
    }

    const { data: docs } = await supabase
      .from('org_context_docs').select('extracted_text').eq('org_id', org.id)

    chatReq = buildChatRequest({
      sections,
      org,
      contextDocs: (docs ?? []).map((d) => d.extracted_text as string),
      history,
      question,
    })
  } catch {
    return NextResponse.json(
      { error: 'Could not prepare an answer. Please try again.' },
      { status: 500 },
    )
  }

  // ---- stream ----
  const encoder = new TextEncoder()
  let full = ''

  const stream = new ReadableStream({
    async start(controller) {
      try {
        const s = chatClient.messages.stream(chatRequestParams(chatReq))
        for await (const event of s) {
          if (
            event.type === 'content_block_delta' &&
            event.delta.type === 'text_delta'
          ) {
            full += event.delta.text
            controller.enqueue(encoder.encode(event.delta.text))
          }
        }
        const final = await s.finalMessage()
        if (final.stop_reason === 'refusal') {
          const notice = '\n\n[The model declined this request.]'
          full += notice
          controller.enqueue(encoder.encode(notice))
        }
      } catch {
        const notice = '\n\n[The answer was interrupted. Please try again.]'
        full += notice
        // The originating error may itself be a client disconnect, which
        // leaves the controller already closed — enqueueing on it would
        // throw again and skip the cleanup below.
        try {
          controller.enqueue(encoder.encode(notice))
        } catch {
          // Nothing to deliver to; the persisted message below still
          // records what happened.
        }
      } finally {
        if (full.trim()) {
          try {
            await supabase.from('messages').insert({
              chat_id: resolvedChatId,
              role: 'assistant',
              content: full,
              citations: injectedIds,
            })
          } catch {
            // Persisting the transcript is best-effort — it must never stop
            // the controller from closing below.
          }
        }
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Chat-Id': resolvedChatId,
      'X-Injected-Playbooks': injectedIds
        .map((id) => `${id}:${slugByPlaybookId[id] ?? ''}`)
        .join(','),
      'X-Matched-Jtbd': matched.map((j) => j.slug).join(','),
    },
  })
}
