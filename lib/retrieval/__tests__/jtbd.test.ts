import { describe, expect, it } from 'vitest'
import { mapPlaybookRow, PLAYBOOK_SELECT, PUBLISHED_JTBD_FILTER } from '@/lib/retrieval/jtbd'

describe('PLAYBOOK_SELECT', () => {
  it('joins contributor, assets, and motions', () => {
    expect(PLAYBOOK_SELECT).toContain('contributors')
    expect(PLAYBOOK_SELECT).toContain('assets')
    expect(PLAYBOOK_SELECT).toContain('playbook_motions')
  })
})

describe('mapPlaybookRow', () => {
  const row = {
    id: 'pb-1',
    source: 'sheet',
    source_hash: 'h',
    status: 'published',
    visibility: 'public',
    contributor_id: 'c1',
    company_slug: 'checksum',
    jtbd_id: 'j1',
    motion_raw: 'Outbound-Sales-led',
    one_sentence: 'Find companies by stack.',
    what_we_tried: null,
    use_when: null,
    do_not_use_when: null,
    desired_outcome: null,
    progress_signals: null,
    inputs_required: null,
    outputs_produced: null,
    what_worked: null,
    what_did_not_work: null,
    evidence: null,
    confidence: 'directional',
    customization: null,
    owner_reviewed: null,
    open_questions: null,
    contributors: { id: 'c1', name: 'Thomas Zang', normalized_name: 'thomas zang', email: null, bio: null },
    assets: [{ id: 'a1', playbook_id: 'pb-1', url: 'https://x.com', label: 'x', kind: 'site' }],
    playbook_motions: [{ motion_slug: 'outbound-sales-led' }],
  }

  it('flattens the joined contributor', () => {
    expect(mapPlaybookRow(row).contributor?.name).toBe('Thomas Zang')
  })

  it('flattens motions to a slug array', () => {
    expect(mapPlaybookRow(row).motions).toEqual(['outbound-sales-led'])
  })

  it('keeps assets as an array', () => {
    expect(mapPlaybookRow(row).assets).toHaveLength(1)
  })

  it('tolerates a missing contributor join', () => {
    const orphan = { ...row, contributors: null }
    expect(mapPlaybookRow(orphan).contributor).toBeNull()
  })

  it('tolerates missing motion and asset joins', () => {
    const bare = { ...row, assets: null, playbook_motions: null }
    expect(mapPlaybookRow(bare).assets).toEqual([])
    expect(mapPlaybookRow(bare).motions).toEqual([])
  })

  it('orders assets by id regardless of the order PostgREST returns them in', () => {
    const assets = [
      { id: 'a3', playbook_id: 'pb-1', url: 'https://c.com', label: 'c', kind: 'site' },
      { id: 'a1', playbook_id: 'pb-1', url: 'https://a.com', label: 'a', kind: 'site' },
      { id: 'a2', playbook_id: 'pb-1', url: 'https://b.com', label: 'b', kind: 'site' },
    ]
    const shuffled = { ...row, assets }
    const reversed = { ...row, assets: [...assets].reverse() }
    expect(mapPlaybookRow(shuffled).assets.map((a) => a.id)).toEqual(['a1', 'a2', 'a3'])
    expect(mapPlaybookRow(reversed).assets.map((a) => a.id)).toEqual(['a1', 'a2', 'a3'])
  })
})

describe('proposal exclusion', () => {
  it('exposes the published-status filter value used by every read path', () => {
    expect(PUBLISHED_JTBD_FILTER).toBe('published')
  })
})
