'use client'

import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { CITE_PROTOCOL, citeUrlTransform, remarkCitations } from '@/lib/markdown/cite'

/**
 * Renders model prose as markdown, with [[pb:id]] markers turned into source
 * links. Raw HTML is NOT enabled and must not be — this renders model output
 * and, from Phase 5, text extracted from uploaded documents.
 */
export function Markdown({
  text,
  validIds = [],
  slugById = {},
}: {
  text: string
  validIds?: string[]
  slugById?: Record<string, string>
}) {
  return (
    <div className="md-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkCitations(validIds)]}
        urlTransform={citeUrlTransform}
        components={{
          a({ href, children, node, ...props }) {
            if (href?.startsWith(CITE_PROTOCOL)) {
              const id = href.slice(CITE_PROTOCOL.length)
              const slug = slugById[id]
              const className =
                'mx-0.5 rounded px-1 font-[family-name:var(--font-space-mono)] text-xs'
              // No known category slug means the link would be dead, so this
              // renders as a plain marker rather than a broken anchor.
              if (!slug) {
                return (
                  <span className={className} style={{ background: 'var(--surface-muted)' }}>
                    source
                  </span>
                )
              }
              return (
                <a
                  href={`/library/${slug}#playbook-${id}`}
                  title="Jump to the playbook this came from"
                  className={`${className} underline`}
                  style={{ background: 'var(--surface-muted)' }}
                >
                  source
                </a>
              )
            }
            return (
              <a href={href} target="_blank" rel="noreferrer" className="underline" {...props}>
                {children}
              </a>
            )
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
}
