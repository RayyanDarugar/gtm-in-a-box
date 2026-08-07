import { NextResponse } from 'next/server'
import type Anthropic from '@anthropic-ai/sdk'
import { createServerClient } from '@/lib/supabase/server'
import { getAnthropicClient, ingestRequestParams } from '@/lib/anthropic'
import { buildIngestRequest } from '@/lib/ingest/prompt'
import { candidatesSchema } from '@/lib/ingest/schema'
import { sanitizeCandidates } from '@/lib/ingest/sanitize'
import {
  MAX_NOTES_CHARS,
  extractFromPdf,
  extractFromText,
  type ExtractResult,
} from '@/lib/ingest/extract-text'
import { getJtbdList } from '@/lib/retrieval/jtbd'

// Cold generation has measured comparably long turnaround to a brief; the
// default serverless timeout is well under that.
export const maxDuration = 300

/**
 * Reads a document and returns the candidate plays it describes. Writes
 * nothing — that is what lets a founder pick which candidates to keep before
 * anything lands in the database, and what lets an MCP tool call extraction
 * without side effects.
 */
export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  // This route is the one Claude call site that had no reason to load the
  // profile. It needs one now only to attribute the spend. One round trip on a
  // route that already allows itself 300 seconds.
  const { data: profile } = await supabase
    .from('profiles').select('org_id').eq('id', user.id).single()
  if (!profile) return NextResponse.json({ error: 'No profile' }, { status: 401 })

  const form = await request.formData()
  const file = form.get('file')
  const pasted = form.get('text')

  let extracted: ExtractResult
  if (file instanceof File && file.size > 0) {
    extracted = await extractFromPdf(new Uint8Array(await file.arrayBuffer()))
  } else if (typeof pasted === 'string') {
    extracted = extractFromText(pasted)
  } else {
    return NextResponse.json({ error: 'Nothing to read here.' }, { status: 400 })
  }
  if (!extracted.ok) return NextResponse.json({ error: extracted.detail }, { status: 400 })

  // Optional steer — "we spent most of this on the design-partner process".
  // Rejected rather than truncated if oversized, matching how this path treats
  // an over-budget document: a silently clipped instruction is worse than none,
  // because the founder cannot tell which half the model acted on.
  const rawNotes = form.get('notes')
  const notes = typeof rawNotes === 'string' ? rawNotes.trim() : ''
  if (notes.length > MAX_NOTES_CHARS) {
    return NextResponse.json(
      {
        error: `That note is ${notes.length.toLocaleString('en-US')} characters. Keep it under ${MAX_NOTES_CHARS.toLocaleString('en-US')} — it is meant to point at what matters, not to restate the document.`,
      },
      { status: 400 },
    )
  }

  const jtbds = await getJtbdList(supabase)
  const request_ = buildIngestRequest(jtbds, extracted.text, notes)

  let message: Anthropic.Message
  try {
    const stream = getAnthropicClient({
      feature: 'ingest',
      surface: 'web',
      // profile.org_id directly — unlike the other routes this one has no need
      // for the full orgs row, and must not add a second query to fetch one.
      orgId: profile.org_id,
    }).messages.stream(ingestRequestParams(request_))
    message = await stream.finalMessage()
  } catch (err) {
    console.error('ingest extract: model call failed', err)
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
      { error: 'The extraction was cut off before it finished. Try again.' },
      { status: 502 },
    )
  }

  const textBlock = message.content.find((b) => b.type === 'text')
  if (!textBlock || textBlock.type !== 'text') {
    return NextResponse.json({ error: 'No candidates returned.' }, { status: 502 })
  }

  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(textBlock.text)
  } catch (err) {
    console.error('ingest extract: response was not valid JSON', err)
    return NextResponse.json(
      { error: 'The extraction response was malformed. Try again.' },
      { status: 502 },
    )
  }

  const parsed = candidatesSchema.safeParse(parsedJson)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Extraction failed validation.', issues: parsed.error.issues },
      { status: 502 },
    )
  }

  const candidates = sanitizeCandidates(parsed.data.candidates, jtbds.map((j) => j.slug))
  return NextResponse.json({ candidates })
}
