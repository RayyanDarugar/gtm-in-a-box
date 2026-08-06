import { describe, expect, it } from 'vitest'
import { INGEST_SYSTEM, buildIngestRequest } from '@/lib/ingest/prompt'
import type { Jtbd } from '@/lib/types'

const jtbds = [
  { slug: 'find-first-customers', title: 'Find your first customers', so_that: 'you have pipeline.' },
  { slug: 'price-it', title: 'Price it', so_that: 'you stop guessing.' },
] as unknown as Jtbd[]

describe('INGEST_SYSTEM', () => {
  it('interpolates nothing — it is the cache prefix', () => {
    expect(INGEST_SYSTEM).not.toContain('${')
  })

  it('names the marker format the importer already recognises', () => {
    expect(INGEST_SYSTEM).toContain('[NEED FROM YOU]')
  })

  it('tells the model confidence is always a marker', () => {
    expect(INGEST_SYSTEM.toLowerCase()).toContain('confidence')
  })

  it('forbids inventing a category slug', () => {
    expect(INGEST_SYSTEM.toLowerCase()).toContain('never invent')
  })
})

describe('buildIngestRequest', () => {
  // The catalog is identical for every user and every upload; the document is
  // the dynamic tail. Getting this backwards costs the cache hit on every call.
  it('caches the catalog block and nothing else, with the document after it', () => {
    const req = buildIngestRequest(jtbds, 'a transcript about outbound')
    const blocks = req.messages[0].content as { text: string; cache_control?: unknown }[]
    const cached = blocks.filter((b) => b.cache_control !== undefined)
    expect(cached).toHaveLength(1)
    expect(blocks.indexOf(cached[0])).toBe(0)
    expect(blocks[0].text).not.toContain('a transcript about outbound')
  })

  it('puts every catalog slug in the cached block', () => {
    const req = buildIngestRequest(jtbds, 'doc')
    const blocks = req.messages[0].content as { text: string }[]
    expect(blocks[0].text).toContain('find-first-customers')
    expect(blocks[0].text).toContain('price-it')
  })

  it('carries the document verbatim', () => {
    const req = buildIngestRequest(jtbds, 'Stack-first prospecting worked.')
    const joined = (req.messages[0].content as { text: string }[]).map((b) => b.text).join('\n')
    expect(joined).toContain('Stack-first prospecting worked.')
  })
})
