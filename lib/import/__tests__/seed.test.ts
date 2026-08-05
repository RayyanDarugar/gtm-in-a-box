import { describe, expect, it } from 'vitest'
import { buildCompanyRows, buildJtbdRows, UNCATEGORIZED_SLUG } from '@/lib/import/seed'

const RAW_JTBD = [
  { title: 'Initial GTM strategy & market context', so_that: 'Get oriented', sort_order: 1 },
  { title: 'Measurement', so_that: 'Evaluate if your motion is working', sort_order: 15 },
]

describe('buildJtbdRows', () => {
  it('slugs each title', () => {
    const rows = buildJtbdRows(RAW_JTBD)
    expect(rows[0].slug).toBe('initial-gtm-strategy-market-context')
  })

  it('assigns a known stage group to every canonical title', () => {
    const rows = buildJtbdRows(RAW_JTBD)
    expect(rows[0].stage_group).toBe('Foundation')
    expect(rows[1].stage_group).toBe('Measurement')
  })

  it('appends the synthetic uncategorized row at sort_order 999', () => {
    const rows = buildJtbdRows(RAW_JTBD)
    const extra = rows.find((r) => r.slug === UNCATEGORIZED_SLUG)
    expect(extra).toBeDefined()
    expect(extra!.sort_order).toBe(999)
  })

  it('preserves the source ordering for canonical rows', () => {
    const rows = buildJtbdRows(RAW_JTBD)
    expect(rows[0].sort_order).toBe(1)
    expect(rows[1].sort_order).toBe(15)
  })

  // The upsert conflicts on slug. Without an explicit status, a sheet category
  // whose slug matches a pending proposal would update that row and leave it
  // 'proposed' — filing every sheet playbook for it under a category the
  // library, chat, and briefs all filter out, with no error anywhere.
  it('marks every row published, including the uncategorized bucket', () => {
    const rows = buildJtbdRows(RAW_JTBD)
    expect(rows.length).toBeGreaterThan(RAW_JTBD.length)
    for (const row of rows) expect(row.status).toBe('published')
  })
})

describe('buildCompanyRows', () => {
  it('maps sheet stage and type strings onto the enums', () => {
    const rows = buildCompanyRows([
      {
        company_id: 'kana',
        name: 'Kana',
        stage: 'Launched/Early Traction',
        type: 'B2B SaaS',
        one_line_summary: 'Agentic marketing platform',
        primary_motion: 'PLG Self-Serve, Inbound/Content-led',
        notes: null,
      },
    ])
    expect(rows[0].stage).toBe('launched_early_traction')
    expect(rows[0].company_type).toBe('b2b_saas')
    expect(rows[0].primary_motions).toEqual(['plg-self-serve', 'inbound-content-led'])
  })

  it('leaves unmapped stage and type as null rather than guessing', () => {
    const rows = buildCompanyRows([
      {
        company_id: 'x',
        name: 'X',
        stage: null,
        type: 'Something Else',
        one_line_summary: null,
        primary_motion: null,
        notes: null,
      },
    ])
    expect(rows[0].stage).toBeNull()
    expect(rows[0].company_type).toBe('other')
  })
})
