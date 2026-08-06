import { describe, expect, it } from 'vitest'
import { sanitizeBriefCitations } from '@/lib/prompts/sanitize'
import type { Brief } from '@/lib/prompts/schemas'

const ALLOWED_IDS = ['pb-real-1', 'pb-real-2']
const ALLOWED_CONTRIBUTORS = ['Thomas Zang']
const ALLOWED = { playbookIds: ALLOWED_IDS, contributorNames: ALLOWED_CONTRIBUTORS }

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
    const out = sanitizeBriefCitations(brief(), { playbookIds: [], contributorNames: [] })
    expect(out.hive_learnings).toEqual([])
    expect(out.first_moves).toEqual([{ move: 'Pull two lookalike accounts', playbook_id: '' }])
  })

  it('does not mutate its input', () => {
    const input = brief({
      hive_learnings: [{ point: 'invented', playbook_id: 'pb-ghost' }],
      who_to_talk_to: [{ contributor: 'Nobody Real', why: 'made up' }],
    })
    sanitizeBriefCitations(input, ALLOWED)
    expect(input.hive_learnings).toEqual([{ point: 'invented', playbook_id: 'pb-ghost' }])
    expect(input.who_to_talk_to).toEqual([{ contributor: 'Nobody Real', why: 'made up' }])
  })

  it('leaves situation alone', () => {
    const out = sanitizeBriefCitations(brief(), ALLOWED)
    expect(out.situation).toBe('Pre-launch, no pipeline.')
  })

  describe('who_to_talk_to', () => {
    it('keeps an entry naming a contributor whose playbook was injected', () => {
      const out = sanitizeBriefCitations(brief(), ALLOWED)
      expect(out.who_to_talk_to).toEqual([{ contributor: 'Thomas Zang', why: 'Ran it at Checksum' }])
    })

    it('drops an entry naming a contributor who was never injected — the failure mode this fix exists to prevent', () => {
      const out = sanitizeBriefCitations(
        brief({ who_to_talk_to: [{ contributor: 'Someone Fabricated', why: 'sounded plausible' }] }),
        ALLOWED,
      )
      expect(out.who_to_talk_to).toEqual([])
    })

    it('empties who_to_talk_to when no playbooks were injected at all', () => {
      const out = sanitizeBriefCitations(brief(), { playbookIds: [], contributorNames: [] })
      expect(out.who_to_talk_to).toEqual([])
    })

    it('matches case-insensitively', () => {
      const out = sanitizeBriefCitations(
        brief({ who_to_talk_to: [{ contributor: 'thomas zang', why: 'Ran it at Checksum' }] }),
        ALLOWED,
      )
      expect(out.who_to_talk_to).toEqual([{ contributor: 'thomas zang', why: 'Ran it at Checksum' }])
    })

    it('matches with collapsed/extra whitespace', () => {
      const out = sanitizeBriefCitations(
        brief({ who_to_talk_to: [{ contributor: '  Thomas   Zang  ', why: 'Ran it at Checksum' }] }),
        ALLOWED,
      )
      expect(out.who_to_talk_to).toEqual([
        { contributor: '  Thomas   Zang  ', why: 'Ran it at Checksum' },
      ])
    })

    // Deliberately strict: a partial name is not treated as a match, even
    // though it is a substring of a real contributor. Fuzzy/partial matching
    // could let a fabricated "Thomas" ride in on a real "Thomas Zang", or
    // match the wrong contributor entirely when two share a first name.
    // Dropping a real contributor whose name the model paraphrased is an
    // acceptable loss; keeping a fabricated one is not.
    it('drops an entry that only partially matches an injected contributor name', () => {
      const out = sanitizeBriefCitations(
        brief({ who_to_talk_to: [{ contributor: 'Thomas', why: 'Ran it at Checksum' }] }),
        ALLOWED,
      )
      expect(out.who_to_talk_to).toEqual([])
    })

    it('keeps valid entries while dropping invalid ones from the same list', () => {
      const out = sanitizeBriefCitations(
        brief({
          who_to_talk_to: [
            { contributor: 'Thomas Zang', why: 'Ran it at Checksum' },
            { contributor: 'Fabricated Person', why: 'made up' },
          ],
        }),
        ALLOWED,
      )
      expect(out.who_to_talk_to).toEqual([{ contributor: 'Thomas Zang', why: 'Ran it at Checksum' }])
    })
  })
})
