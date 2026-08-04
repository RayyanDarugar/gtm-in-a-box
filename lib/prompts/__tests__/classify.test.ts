import { describe, expect, it } from 'vitest'
import {
  buildClassifyRequest,
  classifyJsonSchema,
  classifySchema,
  resolveClassification,
} from '@/lib/prompts/classify'
import type { Jtbd } from '@/lib/types'

function jtbd(slug: string, title: string, order: number): Jtbd {
  return {
    id: `id-${slug}`,
    slug,
    title,
    so_that: `so that ${title}`,
    stage_group: 'Pipeline',
    sort_order: order,
    guide_md: null,
  }
}

const JTBDS = [
  jtbd('icp-definition-and-segmentation', 'ICP definition and segmentation', 2),
  jtbd('outbound-list-building', 'Outbound: list building and account research', 11),
  jtbd('measurement', 'Measurement', 15),
]

describe('classifySchema', () => {
  it('accepts one or two slugs', () => {
    expect(classifySchema.parse({ jtbd_slugs: ['measurement'], no_match: false }).jtbd_slugs)
      .toEqual(['measurement'])
    expect(
      classifySchema.parse({ jtbd_slugs: ['measurement', 'outbound-list-building'], no_match: false })
        .jtbd_slugs,
    ).toHaveLength(2)
  })

  it('rejects more than two slugs — injecting more would blow the corpus up', () => {
    expect(() =>
      classifySchema.parse({ jtbd_slugs: ['a', 'b', 'c'], no_match: false }),
    ).toThrow()
  })

  it('allows an empty slug list when nothing matches', () => {
    expect(() => classifySchema.parse({ jtbd_slugs: [], no_match: true })).not.toThrow()
  })
})

describe('classifyJsonSchema', () => {
  it('sets additionalProperties false as structured outputs require', () => {
    expect(classifyJsonSchema.additionalProperties).toBe(false)
  })

  it('declares both fields required', () => {
    expect(classifyJsonSchema.required).toEqual(['jtbd_slugs', 'no_match'])
  })
})

describe('buildClassifyRequest', () => {
  const req = buildClassifyRequest(JTBDS, 'how do I build a target list?')

  it('lists every candidate slug so the model can only pick a real one', () => {
    const text = (req.messages[0].content as { text: string }[])
      .map((b) => b.text)
      .join('\n')
    for (const j of JTBDS) expect(text).toContain(j.slug)
  })

  it('includes the question', () => {
    const text = (req.messages[0].content as { text: string }[])
      .map((b) => b.text)
      .join('\n')
    expect(text).toContain('how do I build a target list?')
  })

  it('puts the stable catalog before the volatile question', () => {
    const blocks = req.messages[0].content as { text: string }[]
    const catalogIndex = blocks.findIndex((b) => b.text.includes('measurement'))
    const questionIndex = blocks.findIndex((b) => b.text.includes('target list'))
    expect(catalogIndex).toBeLessThan(questionIndex)
  })
})

describe('resolveClassification', () => {
  it('maps slugs back to the real jtbd objects', () => {
    const out = resolveClassification(
      { jtbd_slugs: ['measurement'], no_match: false },
      JTBDS,
    )
    expect(out).toHaveLength(1)
    expect(out[0].id).toBe('id-measurement')
  })

  it('silently drops a slug the model invented', () => {
    const out = resolveClassification(
      { jtbd_slugs: ['measurement', 'not-a-real-slug'], no_match: false },
      JTBDS,
    )
    expect(out.map((j) => j.slug)).toEqual(['measurement'])
  })

  it('returns an empty array on no_match', () => {
    expect(resolveClassification({ jtbd_slugs: [], no_match: true }, JTBDS)).toEqual([])
  })

  it('deduplicates repeated slugs', () => {
    const out = resolveClassification(
      { jtbd_slugs: ['measurement', 'measurement'], no_match: false },
      JTBDS,
    )
    expect(out).toHaveLength(1)
  })
})
