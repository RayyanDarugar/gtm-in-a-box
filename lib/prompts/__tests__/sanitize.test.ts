import { describe, expect, it } from 'vitest'
import { sanitizeBriefCitations } from '@/lib/prompts/sanitize'
import type { Brief } from '@/lib/prompts/schemas'

const ALLOWED = ['pb-real-1', 'pb-real-2']

function brief(over: Partial<Brief> = {}): Brief {
  return {
    situation: 'Pre-launch, no pipeline.',
    first_moves: [{ move: 'Pull two lookalike accounts', playbook_id: 'pb-real-1' }],
    hive_learnings: [{ point: 'Stack-first search won', playbook_id: 'pb-real-1' }],
    avoid: [{ point: 'Pure keyword search', playbook_id: 'pb-real-2' }],
    who_to_talk_to: [{ contributor: 'Thomas Zang', why: 'Ran it at Checksum' }],
    ...over,
  }
}

describe('sanitizeBriefCitations', () => {
  it('leaves a fully valid brief untouched', () => {
    const input = brief()
    expect(sanitizeBriefCitations(input, ALLOWED)).toEqual(input)
  })

  it('drops a hive learning citing an id that was never injected', () => {
    const out = sanitizeBriefCitations(
      brief({ hive_learnings: [{ point: 'invented', playbook_id: 'pb-ghost' }] }),
      ALLOWED,
    )
    expect(out.hive_learnings).toEqual([])
  })

  it('drops an uncited hive learning — a claim about someone with no source', () => {
    const out = sanitizeBriefCitations(
      brief({ hive_learnings: [{ point: 'unsourced', playbook_id: '' }] }),
      ALLOWED,
    )
    expect(out.hive_learnings).toEqual([])
  })

  it('keeps valid hive learnings while dropping invalid ones from the same list', () => {
    const out = sanitizeBriefCitations(
      brief({
        hive_learnings: [
          { point: 'real', playbook_id: 'pb-real-2' },
          { point: 'invented', playbook_id: 'pb-ghost' },
        ],
      }),
      ALLOWED,
    )
    expect(out.hive_learnings).toEqual([{ point: 'real', playbook_id: 'pb-real-2' }])
  })

  // The advice may still be sound; only the attribution was invented.
  it('downgrades a bad citation on an avoid point instead of dropping it', () => {
    const out = sanitizeBriefCitations(
      brief({ avoid: [{ point: 'No paid yet', playbook_id: 'pb-ghost' }] }),
      ALLOWED,
    )
    expect(out.avoid).toEqual([{ point: 'No paid yet', playbook_id: '' }])
  })

  it('downgrades a bad citation on a first move instead of dropping it', () => {
    const out = sanitizeBriefCitations(
      brief({ first_moves: [{ move: 'Ship a landing page', playbook_id: 'pb-ghost' }] }),
      ALLOWED,
    )
    expect(out.first_moves).toEqual([{ move: 'Ship a landing page', playbook_id: '' }])
  })

  it('leaves a legitimately uncited avoid point alone', () => {
    const input = brief({ avoid: [{ point: 'No paid yet', playbook_id: '' }] })
    expect(sanitizeBriefCitations(input, ALLOWED).avoid).toEqual([
      { point: 'No paid yet', playbook_id: '' },
    ])
  })

  it('empties hive_learnings when nothing was injected at all', () => {
    const out = sanitizeBriefCitations(brief(), [])
    expect(out.hive_learnings).toEqual([])
    expect(out.first_moves).toEqual([{ move: 'Pull two lookalike accounts', playbook_id: '' }])
  })

  it('does not mutate its input', () => {
    const input = brief({ hive_learnings: [{ point: 'invented', playbook_id: 'pb-ghost' }] })
    sanitizeBriefCitations(input, ALLOWED)
    expect(input.hive_learnings).toEqual([{ point: 'invented', playbook_id: 'pb-ghost' }])
  })

  it('leaves situation and who_to_talk_to alone', () => {
    const out = sanitizeBriefCitations(brief(), [])
    expect(out.situation).toBe('Pre-launch, no pipeline.')
    expect(out.who_to_talk_to).toEqual([{ contributor: 'Thomas Zang', why: 'Ran it at Checksum' }])
  })
})
