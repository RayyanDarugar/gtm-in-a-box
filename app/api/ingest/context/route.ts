import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { extractFromPdf, extractFromText, type ExtractResult } from '@/lib/ingest/extract-text'

/**
 * Files company context that every prompt path already reads. There is no
 * model call here — the document's own words are the context, and
 * paraphrasing them through a model would only lose detail and add cost.
 */
export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const { data: profile } = await supabase
    .from('profiles').select('org_id').eq('id', user.id).single()
  if (!profile) return NextResponse.json({ error: 'No profile' }, { status: 401 })

  const form = await request.formData()
  const label = (form.get('label') as string | null)?.trim() || null
  const file = form.get('file')
  const pasted = form.get('text')

  let result: ExtractResult
  if (file instanceof File && file.size > 0) {
    result = await extractFromPdf(new Uint8Array(await file.arrayBuffer()))
  } else if (typeof pasted === 'string') {
    result = extractFromText(pasted)
  } else {
    return NextResponse.json({ error: 'Nothing to read here.' }, { status: 400 })
  }

  if (!result.ok) return NextResponse.json({ error: result.detail }, { status: 400 })

  const { error } = await supabase.from('org_context_docs').insert({
    org_id: profile.org_id,
    // `kind` is constrained to ('upload','url'). A paste is neither, but it is
    // direct content rather than a fetched link, so it files as 'upload'
    // alongside a PDF. Verified before choosing this: all three readers
    // (brief, chat, suggestions) select only extracted_text, so nothing
    // distinguishes the two — widening the constraint would add a migration
    // for a value no code reads.
    kind: 'upload',
    label,
    source_url: null,
    // Deliberately null: the file is parsed in this request and discarded.
    // See the spec's "Extract and discard" decision.
    storage_path: null,
    extracted_text: result.text,
  })
  if (error) {
    console.error('ingest context: insert failed', error)
    return NextResponse.json({ error: 'Could not save that. Try again.' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
