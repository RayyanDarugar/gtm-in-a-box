import { describe, expect, it } from 'vitest'
import {
  buildProjectSuggestRequest,
  serializeJobCatalog,
  validateSuggestions,
} from '@/lib/prompts/project-suggest'
import type { JtbdSummary } from '@/lib/retrieval/jtbd'
import type { Org } from '@/lib/types'

function jtbd(over: Partial<JtbdSummary> = {}): JtbdSummary {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    slug: 'icp-definition',
    title: 'ICP definition',
    so_that: 'we know who to sell to',
    stage_group: 'Foundation',
    sort_order: 1,
    guide_md: null,
    playbook_count: 2,
    top_confidence: 'directional',
    motions: [],
    ...over,
  } as JtbdSummary
}

const ORG = {
  id: 'o1',
  name: 'Kana',
  description: 'a dev tool',
  problem_solved: null,
  icp: 'platform teams',
  stage: 'early_build_prelaunch',
  company_type: 'dev_tool_infra',
  target_motions: ['outbound_sales_led'],
} as unknown as Org

describe('serializeJobCatalog', () => {
  it('includes the id, title, so_that and playbook count of each job', () => {
    const text = serializeJobCatalog([jtbd()])
    expect(text).toContain('11111111-1111-1111-1111-111111111111')
    expect(text).toContain('ICP definition')
    expect(text).toContain('we know who to sell to')
    expect(text).toContain('2')
  })

  // A job with no live playbooks is a weaker suggestion. The model should be
  // told so rather than discovering an empty shelf after the founder clicks.
  it('marks a job with no playbooks as having no coverage', () => {
    const text = serializeJobCatalog([jtbd({ playbook_count: 0 })])
    expect(text.toLowerCase()).toContain('no playbooks')
  })
})

describe('buildProjectSuggestRequest', () => {
  const base = {
    jtbds: [jtbd()],
    org: ORG,
    goal: '1000 developer users by August 31',
    existingTasks: [],
  }

  it('puts the cache breakpoint on the job catalog and nothing earlier', () => {
    const { messages } = buildProjectSuggestRequest(base)
    const blocks = messages[0].content as { text: string; cache_control?: unknown }[]
    expect(blocks[0].cache_control).toBeDefined()
    expect(blocks[0].text).toContain('ICP definition')
  })

  // The catalog must be byte-identical across tenants or the cache never hits.
  it('produces an identical first block for two different companies', () => {
    const a = buildProjectSuggestRequest(base)
    const b = buildProjectSuggestRequest({
      ...base,
      org: { ...ORG, name: 'Checksum', icp: 'QA leads' } as unknown as Org,
      goal: 'something else entirely',
    })
    const first = (r: typeof a) => (r.messages[0].content as { text: string }[])[0].text
    expect(first(a)).toBe(first(b))
  })

  it('orders the blocks catalog, then org context, then goal', () => {
    const { messages } = buildProjectSuggestRequest(base)
    const texts = (messages[0].content as { text: string }[]).map((b) => b.text)
    expect(texts[1]).toContain('Kana')
    expect(texts[2]).toContain('1000 developer users by August 31')
  })

  it('tells the model which jobs are already on the board', () => {
    const { messages } = buildProjectSuggestRequest({
      ...base,
      existingTasks: [{ jtbd_id: '11111111-1111-1111-1111-111111111111', title: 'ICP definition' }],
    })
    const texts = (messages[0].content as { text: string }[]).map((b) => b.text)
    expect(texts[2]).toContain('ICP definition')
  })
})

describe('validateSuggestions', () => {
  const allowed = new Map([
    ['11111111-1111-1111-1111-111111111111', 'ICP definition'],
    ['22222222-2222-2222-2222-222222222222', 'Positioning'],
  ])

  it('keeps a suggestion whose id was injected, taking the title from the catalog', () => {
    const out = validateSuggestions(
      { tasks: [{ jtbd_id: '11111111-1111-1111-1111-111111111111', rationale: 'you have no ICP yet' }] },
      allowed,
      new Set(),
    )
    expect(out).toEqual([
      {
        jtbd_id: '11111111-1111-1111-1111-111111111111',
        title: 'ICP definition',
        rationale: 'you have no ICP yet',
      },
    ])
  })

  // The load-bearing rule: the model does not get to invent a card.
  it('drops an id that was never injected', () => {
    const out = validateSuggestions(
      { tasks: [{ jtbd_id: '99999999-9999-9999-9999-999999999999', rationale: 'made up' }] },
      allowed,
      new Set(),
    )
    expect(out).toEqual([])
  })

  it('drops a job already on the board so the loop cannot re-suggest it', () => {
    const out = validateSuggestions(
      { tasks: [{ jtbd_id: '11111111-1111-1111-1111-111111111111', rationale: 'again' }] },
      allowed,
      new Set(['11111111-1111-1111-1111-111111111111']),
    )
    expect(out).toEqual([])
  })

  it('de-duplicates a job the model returned twice', () => {
    const out = validateSuggestions(
      {
        tasks: [
          { jtbd_id: '22222222-2222-2222-2222-222222222222', rationale: 'first' },
          { jtbd_id: '22222222-2222-2222-2222-222222222222', rationale: 'second' },
        ],
      },
      allowed,
      new Set(),
    )
    expect(out).toHaveLength(1)
    expect(out[0].rationale).toBe('first')
  })

  it('returns an empty array for malformed output rather than throwing', () => {
    expect(validateSuggestions(null, allowed, new Set())).toEqual([])
    expect(validateSuggestions({}, allowed, new Set())).toEqual([])
    expect(validateSuggestions({ tasks: 'nope' }, allowed, new Set())).toEqual([])
    expect(validateSuggestions({ tasks: [{ rationale: 'no id' }] }, allowed, new Set())).toEqual([])
  })
})
