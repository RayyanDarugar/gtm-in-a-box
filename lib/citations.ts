export type Segment =
  | { kind: 'text'; text: string }
  | { kind: 'cite'; playbookId: string }

const MARKER = /\[\[pb:([0-9a-fA-F-]{36})\]\]/g

/**
 * Splits assistant text into renderable segments.
 * A marker whose id was not injected into the prompt is DROPPED, not rendered —
 * a hallucinated citation must never appear as a real source link.
 */
export function parseCitations(
  text: string,
  validIds: string[],
): { segments: Segment[]; invalidIds: string[] } {
  const valid = new Set(validIds)
  const segments: Segment[] = []
  const invalid = new Set<string>()

  let cursor = 0
  for (const match of text.matchAll(MARKER)) {
    const start = match.index ?? 0
    if (start > cursor) {
      segments.push({ kind: 'text', text: text.slice(cursor, start) })
    }
    const id = match[1]
    if (valid.has(id)) {
      segments.push({ kind: 'cite', playbookId: id })
    } else {
      invalid.add(id)
    }
    cursor = start + match[0].length
  }

  if (cursor < text.length) {
    segments.push({ kind: 'text', text: text.slice(cursor) })
  }
  if (segments.length === 0) segments.push({ kind: 'text', text: '' })

  return { segments, invalidIds: [...invalid] }
}
