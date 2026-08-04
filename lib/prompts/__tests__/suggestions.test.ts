import { describe, expect, it } from 'vitest'
import {
  buildSuggestionsRequest,
  suggestionsJsonSchema,
  suggestionsSchema,
} from '@/lib/prompts/suggestions'
import type { JtbdSummary } from '@/lib/retrieval/jtbd'
import type { Org } from '@/lib/types'

const CANDIDATES: JtbdSummary[] = [
  {
    id: 'id-1', slug: 'icp-definition', title: 'ICP definition and segmentation',
    so_that: 'Decide who to go after first', stage_group: 'Foundation',
    sort_order: 2, guide_md: null, playbook_count: 2, top_confidence: 'directional',
    motions: [],
  },
]

const org: Org = {
  id: 'o1', name: 'Majordomo', slug: 'majordomo',
  description: 'LLM observability.', problem_solved: null, icp: null,
  stage: 'pre_idea_concept', company_type: 'dev_tool_infra',
  target_motions: ['plg-self-serve'], invite_code: 'ABC',
}

describe('suggestionsSchema', () => {
  const valid = {
    suggestions: [{ jtbd_slug: 'icp-definition', reason: 'You have no ICP written down yet.' }],
  }

  it('accepts a well-formed set', () => {
    expect(suggestionsSchema.parse(valid).suggestions).toHaveLength(1)
  })

  it('requires a reason on every suggestion', () => {
    expect(() =>
      suggestionsSchema.parse({ suggestions: [{ jtbd_slug: 'x' }] }),
    ).toThrow()
  })

  it('caps the set at five', () => {
    const six = {
      suggestions: Array.from({ length: 6 }, (_, i) => ({
        jtbd_slug: `s${i}`, reason: 'r',
      })),
    }
    expect(() => suggestionsSchema.parse(six)).toThrow()
  })
})

describe('suggestionsJsonSchema', () => {
  it('sets additionalProperties false on every object', () => {
    expect(suggestionsJsonSchema.additionalProperties).toBe(false)
    const item = suggestionsJsonSchema.properties.suggestions.items as Record<string, unknown>
    expect(item.additionalProperties).toBe(false)
  })
})

describe('buildSuggestionsRequest', () => {
  const req = buildSuggestionsRequest(CANDIDATES, org)
  const blocks = req.messages[0].content as { text: string; cache_control?: unknown }[]

  it('only offers slugs from the candidate list', () => {
    expect(blocks.map((b) => b.text).join('\n')).toContain('icp-definition')
  })

  it('includes the company profile so the reason can be specific', () => {
    expect(blocks.map((b) => b.text).join('\n')).toContain('Majordomo')
  })

  it('marks no block for caching — the candidate list is per-org', () => {
    for (const b of blocks) expect(b.cache_control).toBeUndefined()
  })
})
