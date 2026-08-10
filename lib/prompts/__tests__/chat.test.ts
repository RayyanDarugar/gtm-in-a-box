import { describe, expect, it } from 'vitest'
import { buildChatRequest, serializeChatCorpus, CHAT_SYSTEM } from '@/lib/prompts/chat'
import type { Jtbd, Org, PlaybookWithRelations } from '@/lib/types'

function jtbd(slug: string): Jtbd {
  return {
    id: `id-${slug}`, slug, title: `Title ${slug}`, so_that: 'so that',
    stage_group: 'Pipeline', sort_order: 1, guide_md: null,
  }
}

function pb(over: Partial<PlaybookWithRelations> = {}): PlaybookWithRelations {
  return {
    id: 'pb-1', source: 'sheet', source_hash: 'h', status: 'published',
    visibility: 'public', contributor_id: 'c1', company_slug: 'checksum',
    jtbd_id: 'id-a', motion_raw: null, one_sentence: 'Find companies by stack.',
    what_we_tried: 'TheirStack then Apollo.', use_when: 'stack-defined segment',
    do_not_use_when: 'high volume', desired_outcome: null, progress_signals: null,
    inputs_required: null, outputs_produced: null, what_worked: null,
    what_did_not_work: null, evidence: null, confidence: 'directional',
    customization: null, owner_reviewed: null, open_questions: null,
    contributor: { id: 'c1', name: 'Thomas Zang', normalized_name: 'thomas zang', email: null, bio: null },
    assets: [], motions: [], ...over,
  }
}

const org: Org = {
  id: 'o1', name: 'Majordomo', slug: 'majordomo',
  description: 'LLM observability.', problem_solved: null, icp: null,
  stage: 'pre_idea_concept', company_type: 'dev_tool_infra',
  target_motions: [], invite_code: 'ABC',
}

describe('CHAT_SYSTEM', () => {
  it('is a frozen constant with no interpolation', () => {
    expect(CHAT_SYSTEM).not.toContain('${')
  })

  it('specifies the inline citation marker format', () => {
    expect(CHAT_SYSTEM).toContain('[[pb:')
  })

  it('does not tell the model to open with a coverage disclaimer', () => {
    // Whitespace-tolerant: the old wording wrapped "first" and "sentence"
    // across a line break, so a literal `.toContain('first sentence')`
    // would not have caught it.
    expect(CHAT_SYSTEM).not.toMatch(/first\s+sentence/i)
    expect(CHAT_SYSTEM).not.toContain('say so plainly')
  })

  it('permits general practice explicitly', () => {
    expect(CHAT_SYSTEM.toLowerCase()).toContain('general practice')
  })
})

describe('serializeChatCorpus', () => {
  it('includes each section and its playbook ids', () => {
    const text = serializeChatCorpus([
      { jtbd: jtbd('a'), playbooks: [pb({ id: 'pb-a' })] },
      { jtbd: jtbd('b'), playbooks: [pb({ id: 'pb-b' })] },
    ])
    expect(text).toContain('pb-a')
    expect(text).toContain('pb-b')
  })

  it('states the gap plainly when no sections matched', () => {
    expect(serializeChatCorpus([])).toMatch(/no .*strategies/i)
  })

  it('excludes needs_review playbooks', () => {
    const text = serializeChatCorpus([
      { jtbd: jtbd('a'), playbooks: [pb({ id: 'ok' }), pb({ id: 'bad', status: 'needs_review' })] },
    ])
    expect(text).toContain('ok')
    expect(text).not.toContain('bad')
  })

  it('is deterministic for the same input', () => {
    const args = [{ jtbd: jtbd('a'), playbooks: [pb({ id: 'x' }), pb({ id: 'y' })] }]
    expect(serializeChatCorpus(args)).toBe(serializeChatCorpus(args))
  })
})

describe('buildChatRequest', () => {
  const req = buildChatRequest({
    sections: [{ jtbd: jtbd('a'), playbooks: [pb()] }],
    org,
    contextDocs: [],
    history: [{ role: 'user', content: 'earlier question' }],
    question: 'how do I build a list?',
  })
  const blocks = req.messages[0].content as { type: string; text: string; cache_control?: unknown }[]

  it('puts the corpus first and marks only it for caching', () => {
    expect(blocks[0].text).toContain('pb-1')
    expect(blocks[0].cache_control).toEqual({ type: 'ephemeral' })
    for (const b of blocks.slice(1)) expect(b.cache_control).toBeUndefined()
  })

  it('keeps the org name out of the cached block', () => {
    expect(blocks[0].text).not.toContain('Majordomo')
  })

  it('keeps prior conversation out of the cached block', () => {
    expect(blocks[0].text).not.toContain('earlier question')
  })

  it('includes the history and the new question after the breakpoint', () => {
    const after = blocks.slice(1).map((b) => b.text).join('\n')
    expect(after).toContain('earlier question')
    expect(after).toContain('how do I build a list?')
  })
})
