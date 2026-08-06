import { extractText as unpdfExtractText, getDocumentProxy } from 'unpdf'

/**
 * A forty-minute transcript runs roughly 40,000–55,000 characters, so this
 * leaves headroom for a long strategy doc while keeping one upload's cost
 * bounded. Rejecting past it beats truncating: a silently clipped document
 * produces a worse extraction the reader cannot diagnose.
 */
export const MAX_INPUT_CHARS = 120_000

/**
 * The optional steering note on an upload. Two thousand characters is several
 * paragraphs — enough to name the concepts and processes worth looking for,
 * and far short of somewhere to paste a second document. The note is direction
 * for the model, never a source of facts (see rule 10 in the ingest prompt), so
 * length beyond this buys nothing and only dilutes the real document.
 */
export const MAX_NOTES_CHARS = 2_000

/**
 * Ceiling on the sum of `length(extracted_text)` across one org's
 * `org_context_docs` rows, existing plus incoming. This is not about any one
 * upload — MAX_INPUT_CHARS already bounds that — it is about the org's
 * running total, because every doc that lands here gets re-interpolated,
 * uncached, into every brief, chat turn, and suggestions refresh for that org
 * from then on (see lib/prompts/brief.ts and the matching chat/suggestions
 * shape: contextDocs sits after the prompt-cache breakpoint). There is no
 * delete UI yet, so this total only grows.
 *
 * 300,000 is 2.5x a single upload's cap: comfortable room for several real
 * documents — a couple of near-max strategy docs, or half a dozen ordinary
 * meeting transcripts at the ~40,000–55,000 characters a forty-minute one
 * tends to run — while keeping the permanent per-request resend (roughly
 * 75,000 tokens at the ceiling, at the usual ~4 characters/token) bounded
 * rather than unbounded.
 */
export const MAX_ORG_CONTEXT_CHARS = 300_000

export type ExtractResult =
  | { ok: true; text: string }
  | { ok: false; reason: 'empty' | 'no-text-layer' | 'too-long'; detail: string }

function budget(text: string): ExtractResult {
  const trimmed = text.trim()
  if (!trimmed) return { ok: false, reason: 'empty', detail: 'There is nothing to read here.' }
  if (trimmed.length > MAX_INPUT_CHARS) {
    return {
      ok: false,
      reason: 'too-long',
      detail: `That is ${trimmed.length.toLocaleString('en-US')} characters. The limit is ${MAX_INPUT_CHARS.toLocaleString('en-US')} — try the most relevant section.`,
    }
  }
  return { ok: true, text: trimmed }
}

export function extractFromText(raw: string): ExtractResult {
  return budget(raw)
}

/**
 * PDF text layer only. A scanned or image-only PDF yields nothing, which is
 * reported as `no-text-layer` rather than as a parse failure — the user's fix
 * is to paste the text, and telling them the file is broken sends them
 * looking for a bug instead.
 */
export async function extractFromPdf(bytes: Uint8Array): Promise<ExtractResult> {
  let joined: string
  try {
    const pdf = await getDocumentProxy(bytes)
    const { text } = await unpdfExtractText(pdf, { mergePages: true })
    joined = Array.isArray(text) ? text.join('\n') : text
  } catch {
    return {
      ok: false,
      reason: 'no-text-layer',
      detail: 'Could not read this PDF. If it is a scan, paste the text instead.',
    }
  }

  if (!joined.trim()) {
    return {
      ok: false,
      reason: 'no-text-layer',
      detail: 'This PDF has no selectable text — it may be a scan. Paste the text instead.',
    }
  }
  return budget(joined)
}
