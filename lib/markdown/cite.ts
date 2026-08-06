import { visit } from 'unist-util-visit'
import { defaultUrlTransform } from 'react-markdown'
import type { PhrasingContent, Root } from 'mdast'

/**
 * Citations are rewritten inside the markdown tree rather than by splitting
 * the raw string before rendering. The prompt asks for the marker immediately
 * after the sentence it supports, which routinely lands inside a list item or
 * a bold span — splitting first would cut those constructs in half and the
 * markdown either side would fail to parse.
 */
export const CITE_PROTOCOL = 'cite:'

const MARKER = /\[\[pb:([0-9a-fA-F-]{36})\]\]/g

/**
 * Splits one text value on citation markers.
 * Returns null when there is nothing to do, so untouched nodes are not
 * needlessly replaced. A marker whose id was never injected is dropped
 * entirely rather than rendered — the same guarantee sanitizeBriefCitations
 * (lib/prompts/sanitize.ts) gives the brief path's structured playbook_id
 * citations, applied here to chat's inline markers instead.
 */
export function splitCitations(value: string, valid: Set<string>): PhrasingContent[] | null {
  // A plain substring guard, not MARKER.test(). MARKER carries the `g` flag,
  // and `test` advances lastIndex on a global regex — a stateful trap that
  // makes every second call on the same module-level regex disagree with the
  // first. matchAll below reads lastIndex but does not mutate it.
  if (!value.includes('[[pb:')) return null

  const out: PhrasingContent[] = []
  let cursor = 0

  for (const match of value.matchAll(MARKER)) {
    const start = match.index ?? 0
    if (start > cursor) {
      out.push({ type: 'text', value: value.slice(cursor, start) })
    }
    const id = match[1]
    if (valid.has(id)) {
      out.push({
        type: 'link',
        url: `${CITE_PROTOCOL}${id}`,
        children: [{ type: 'text', value: 'source' }],
      })
    }
    cursor = start + match[0].length
  }

  if (cursor < value.length) {
    out.push({ type: 'text', value: value.slice(cursor) })
  }

  return out
}

/** remark plugin factory. Call as `remarkCitations(ids)` in `remarkPlugins`. */
export function remarkCitations(validIds: string[]) {
  const valid = new Set(validIds)
  return () => (tree: Root) => {
    visit(tree, 'text', (node, index, parent) => {
      if (!parent || index === null || index === undefined) return
      const replacement = splitCitations(node.value, valid)
      if (replacement === null) return
      // `parent` is typed as the union of every node that can hold children,
      // so its `children` is not assignable from PhrasingContent[] without a
      // cast. A `text` node only ever sits in a phrasing parent in practice.
      ;(parent as { children: PhrasingContent[] }).children.splice(index, 1, ...replacement)
      // Resume past what we just inserted; the inserted link's own text child
      // ("source") must not be re-scanned.
      return index + replacement.length
    })
  }
}

/**
 * react-markdown's default urlTransform strips protocols it does not
 * recognise, which would blank every citation href. Pass ours through and
 * defer to the default for everything else, so javascript: URLs are still
 * removed.
 */
export function citeUrlTransform(url: string): string {
  if (url.startsWith(CITE_PROTOCOL)) return url
  return defaultUrlTransform(url)
}
