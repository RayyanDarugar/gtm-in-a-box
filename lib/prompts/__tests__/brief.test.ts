import { describe, expect, it } from 'vitest'
import { BRIEF_SYSTEM, buildBriefRequest, corpusHash, profileHash, serializeCorpus } from '@/lib/prompts/brief'
import type { Jtbd, Org, PlaybookWithRelations } from '@/lib/types'

const jtbd: Jtbd = {
  id: 'j1',
  slug: 'outbound-list-building',
  title: 'Outbound: list building and account research',
  so_that: 'Build a target list worth sending to',
  stage_group: 'Pipeline',
  sort_order: 11,
  guide_md: null,
}

function pb(over: Partial<PlaybookWithRelations> = {}): PlaybookWithRelations {
  return {
    id: 'pb-1',
    source: 'sheet',
    source_hash: 'h1',
    status: 'published',
    visibility: 'public',
    contributor_id: 'c1',
    company_slug: 'checksum',
    jtbd_id: 'j1',
    motion_raw: 'Outbound-Sales-led',
    one_sentence: 'Find companies by tech stack.',
    what_we_tried: 'TheirStack search then Apollo qualification.',
    use_when: 'You sell into a stack-defined segment.',
    do_not_use_when: 'When volume is high — build agentic infra instead.',
    desired_outcome: 'Warm leads.',
    progress_signals: 'Qualified count.',
    inputs_required: 'TheirStack access.',
    outputs_produced: 'Qualified list.',
    what_worked: 'Stack-first search.',
    what_did_not_work: 'Pure keyword search.',
    evidence: '248 rejections analyzed.',
    confidence: 'directional',
    customization: 'Swap the stack.',
    owner_reviewed: 'Thomas, July 28',
    open_questions: null,
    contributor: {
      id: 'c1',
      name: 'Thomas Zang',
      normalized_name: 'thomas zang',
      email: null,
      bio: null,
    },
    assets: [],
    motions: ['outbound-sales-led'],
    ...over,
  }
}

const org: Org = {
  id: 'o1',
  name: 'Majordomo',
  slug: 'majordomo',
  description: 'LLM observability and spend control.',
  problem_solved: 'Teams cannot see token spend.',
  icp: 'Platform engineers.',
  stage: 'pre_idea_concept',
  company_type: 'dev_tool_infra',
  target_motions: ['plg-self-serve'],
  invite_code: 'ABC123',
}

describe('serializeCorpus', () => {
  it('orders playbooks by confidence, strongest first', () => {
    const text = serializeCorpus(jtbd, [
      pb({ id: 'weak', confidence: 'unproven' }),
      pb({ id: 'strong', confidence: 'repeated_successfully' }),
    ])
    expect(text.indexOf('strong')).toBeLessThan(text.indexOf('weak'))
  })

  it('breaks confidence ties by id so serialization is deterministic', () => {
    const a = serializeCorpus(jtbd, [pb({ id: 'b' }), pb({ id: 'a' })])
    const b = serializeCorpus(jtbd, [pb({ id: 'a' }), pb({ id: 'b' })])
    expect(a).toBe(b)
  })

  it('includes the playbook id so the model can cite it', () => {
    expect(serializeCorpus(jtbd, [pb()])).toContain('pb-1')
  })

  it('includes the do-not-use guidance', () => {
    expect(serializeCorpus(jtbd, [pb()])).toContain('build agentic infra instead')
  })

  it('includes the human guide when one exists', () => {
    const withGuide = { ...jtbd, guide_md: '# How to build a list' }
    expect(serializeCorpus(withGuide, [pb()])).toContain('# How to build a list')
  })

  it('states the gap explicitly when there are no strategies', () => {
    expect(serializeCorpus(jtbd, [])).toMatch(/no strategies/i)
  })
})

describe('corpusHash', () => {
  it('is stable regardless of input ordering', () => {
    expect(corpusHash(jtbd, [pb({ id: 'a' }), pb({ id: 'b' })])).toBe(
      corpusHash(jtbd, [pb({ id: 'b' }), pb({ id: 'a' })]),
    )
  })

  it('changes when a playbook changes', () => {
    expect(corpusHash(jtbd, [pb()])).not.toBe(corpusHash(jtbd, [pb({ evidence: 'new' })]))
  })

  it('changes when jtbd.guide_md changes', () => {
    const withGuide = { ...jtbd, guide_md: '# How to build a list' }
    expect(corpusHash(jtbd, [pb()])).not.toBe(corpusHash(withGuide, [pb()]))
  })

  it('does not change when a needs_review playbook is added', () => {
    const published = corpusHash(jtbd, [pb()])
    const withQuarantined = corpusHash(jtbd, [
      pb(),
      pb({ id: 'pb-bad', status: 'needs_review' }),
    ])
    expect(withQuarantined).toBe(published)
  })
})

describe('profileHash', () => {
  // Regression guard: `/team` lets any member rename the company at any
  // time, and `serializeOrg` puts `org.name` straight into the prompt
  // (both the brief and suggestions prompts). If the hash stops covering
  // `name`, a rename stops invalidating cached briefs/suggestions — this
  // must fail if that coverage is ever reverted.
  it('changes when only org.name differs', () => {
    expect(profileHash(org, [])).not.toBe(profileHash({ ...org, name: 'Renamed Co' }, []))
  })

  it('is stable across calls for the same org and context docs', () => {
    expect(profileHash(org, ['doc one'])).toBe(profileHash(org, ['doc one']))
  })
})

describe('buildBriefRequest', () => {
  const req = buildBriefRequest({ jtbd, playbooks: [pb()], org, contextDocs: [] })
  const blocks = req.messages[0].content as { type: string; text: string; cache_control?: unknown }[]

  it('puts the corpus in the first content block', () => {
    expect(blocks[0].text).toContain('pb-1')
  })

  it('puts the cache breakpoint on the corpus block and nowhere else', () => {
    expect(blocks[0].cache_control).toEqual({ type: 'ephemeral' })
    for (const block of blocks.slice(1)) {
      expect(block.cache_control).toBeUndefined()
    }
  })

  it('puts org context strictly after the breakpoint', () => {
    const orgBlockIndex = blocks.findIndex((b) => b.text.includes('Majordomo'))
    expect(orgBlockIndex).toBeGreaterThan(0)
  })

  it('keeps the org name out of the cached prefix', () => {
    expect(blocks[0].text).not.toContain('Majordomo')
  })

  it('excludes needs_review playbooks from the corpus', () => {
    const withQuarantined = buildBriefRequest({
      jtbd,
      playbooks: [pb(), pb({ id: 'pb-bad', status: 'needs_review' })],
      org,
      contextDocs: [],
    })
    const corpus = (withQuarantined.messages[0].content as { text: string }[])[0].text
    expect(corpus).not.toContain('pb-bad')
  })

  it('sends the system prompt as a frozen string', () => {
    expect(typeof req.system).toBe('string')
    expect(req.system).toContain('cite')
  })
})

describe('BRIEF_SYSTEM', () => {
  it('interpolates nothing — it is the cache prefix', () => {
    expect(BRIEF_SYSTEM).not.toContain('${')
  })

  it('names the new fields rather than the removed ones', () => {
    expect(BRIEF_SYSTEM).toContain('situation')
    expect(BRIEF_SYSTEM).toContain('first_moves')
    expect(BRIEF_SYSTEM).not.toContain('what_it_is')
    expect(BRIEF_SYSTEM).not.toContain('first_steps')
  })

  it('tells the model an empty playbook_id means general practice', () => {
    expect(BRIEF_SYSTEM).toContain('playbook_id')
    // Whitespace-tolerant: check the rule's substance, not just that the
    // field name appears somewhere — this fails if rule 3's empty-string
    // instruction is reworded or dropped, even though `playbook_id` still
    // shows up elsewhere in the prompt.
    expect(BRIEF_SYSTEM).toMatch(/use an empty string[\s\S]*when the point is general practice/i)
  })

  // Regression guard on the thing a prompt rewrite is most likely to break by
  // accident: the corpus must stay the single cached breakpoint, with nothing
  // org-specific ahead of it, or the prefix stops matching across orgs.
  it('keeps one cache breakpoint, on the corpus, with nothing dynamic before it', () => {
    const req = buildBriefRequest({ jtbd, playbooks: [pb()], org, contextDocs: [] })
    const blocks = req.messages[0].content as { text: string; cache_control?: unknown }[]
    const cached = blocks.filter((b) => b.cache_control !== undefined)
    expect(cached).toHaveLength(1)
    expect(blocks.indexOf(cached[0])).toBe(0)
    expect(blocks[0].text).not.toContain(org.name)
  })

  // who_to_talk_to had no rule at all — nothing told the model it could only
  // name a contributor actually present in a supplied strategy. Without this,
  // a job with no strategies could still get a name pulled from world
  // knowledge, which the sanitizer alone cannot catch (it has no idea what
  // "world knowledge" looks like — it only has the injected allowlist).
  it('restricts who_to_talk_to to contributors from supplied strategies', () => {
    expect(BRIEF_SYSTEM).toContain('who_to_talk_to')
    expect(BRIEF_SYSTEM).toMatch(
      /who_to_talk_to[\s\S]*only a contributor whose strategy was supplied/i,
    )
  })

  it('tells the model to return an empty who_to_talk_to array with no strategies, same as hive_learnings', () => {
    // \s+ rather than literal spaces: the prompt hard-wraps at ~78 columns,
    // so this phrase legitimately breaks across a newline in rule 4 already.
    const matches = BRIEF_SYSTEM.match(
      /if\s+no\s+strategies\s+were\s+supplied,\s+return\s+an\s+empty\s+array/gi,
    )
    expect(matches).not.toBeNull()
    expect(matches!.length).toBeGreaterThanOrEqual(2)
  })

  // Markdown rendering shipped for `situation` only; the list fields were
  // left interpolated as raw strings, so `**bold**` in a first move would
  // arrive as literal asterisks — the exact defect this phase existed to fix.
  it('tells the model situation renders as markdown and every other field as plain text', () => {
    expect(BRIEF_SYSTEM).toMatch(/situation[\s\S]*is rendered as markdown/i)
    expect(BRIEF_SYSTEM).toMatch(
      /first_moves[\s\S]*hive_learnings[\s\S]*avoid[\s\S]*(as )?plain sentences/i,
    )
  })
})
