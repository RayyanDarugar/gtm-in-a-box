import type { SupabaseClient } from '@supabase/supabase-js'
import { MOTIONS, type CompanyType, type Stage } from '@/lib/types'
import type { RawCompany, RawJtbd, WorkbookData } from './read-xlsx'
import { slugify, splitMotions } from './normalize'

export const UNCATEGORIZED_SLUG = 'uncategorized'

/** Maps each canonical JTBD title to its stage band. Spec §4.6. */
export const STAGE_GROUPS: Record<string, string> = {
  'Initial GTM strategy & market context': 'Foundation',
  'ICP definition and segmentation': 'Foundation',
  'Buyer and customer discovery': 'Discovery',
  'Positioning and messaging': 'Foundation',
  'Brand and product marketing foundations': 'Foundation',
  'Design-partner sourcing and recruitment': 'Discovery',
  'Early-customer onboarding, feedback, and conversion': 'Discovery',
  'Website and landing pages': 'Presence',
  'Founder-led content and organic storytelling': 'Demand',
  'Social, community, and earned media': 'Demand',
  'Outbound: list building and account research': 'Pipeline',
  'Outbound: messaging and execution': 'Pipeline',
  'Partnerships and business development': 'Partnerships',
  'CRM, data, and lead operations': 'Operations',
  Measurement: 'Measurement',
}

export interface JtbdSeedRow {
  slug: string
  title: string
  so_that: string
  stage_group: string
  sort_order: number
  /** Always 'published'. The sheet is the published taxonomy, and the upsert
   *  conflicts on slug: without this, a sheet category whose slug matches a
   *  pending proposal would update that row and leave it `proposed`, filing
   *  every sheet playbook for it under a category the library cannot see. */
  status: 'published'
}

export interface CompanySeedRow {
  slug: string
  name: string
  stage: Stage | null
  company_type: CompanyType | null
  one_line_summary: string | null
  primary_motions: string[]
  notes: string | null
}

const STAGE_MAP: Record<string, Stage> = {
  'pre-idea/concept': 'pre_idea_concept',
  'early build (pre-launch)': 'early_build_prelaunch',
  'launched/early traction': 'launched_early_traction',
  scaling: 'scaling',
}

const TYPE_MAP: Record<string, CompanyType> = {
  'b2b saas': 'b2b_saas',
  consumer: 'consumer',
  'dev tool/infra': 'dev_tool_infra',
  other: 'other',
}

export function buildJtbdRows(raw: RawJtbd[]): JtbdSeedRow[] {
  const rows: JtbdSeedRow[] = raw.map((r) => ({
    slug: slugify(r.title),
    title: r.title,
    so_that: r.so_that,
    stage_group: STAGE_GROUPS[r.title] ?? 'Foundation',
    sort_order: r.sort_order,
    status: 'published',
  }))

  rows.push({
    slug: UNCATEGORIZED_SLUG,
    title: 'Uncategorized',
    so_that: 'Rows whose category was left as "Other" in the source sheet.',
    stage_group: 'Admin',
    sort_order: 999,
    status: 'published',
  })

  return rows
}

export function buildCompanyRows(raw: RawCompany[]): CompanySeedRow[] {
  return raw.map((r) => ({
    slug: r.company_id,
    name: r.name,
    stage: r.stage ? (STAGE_MAP[r.stage.toLowerCase().trim()] ?? null) : null,
    company_type: r.type ? (TYPE_MAP[r.type.toLowerCase().trim()] ?? 'other') : null,
    one_line_summary: r.one_line_summary,
    primary_motions: splitMotions(r.primary_motion),
    notes: r.notes,
  }))
}

export async function seedTaxonomy(db: SupabaseClient, wb: WorkbookData): Promise<void> {
  const motions = MOTIONS.map((m) => ({ slug: m.slug, label: m.label }))
  const { error: mErr } = await db.from('motions').upsert(motions, { onConflict: 'slug' })
  if (mErr) throw new Error(`seed motions: ${mErr.message}`)

  const { error: jErr } = await db
    .from('jtbd')
    .upsert(buildJtbdRows(wb.jtbd), { onConflict: 'slug' })
  if (jErr) throw new Error(`seed jtbd: ${jErr.message}`)

  const { error: cErr } = await db
    .from('companies')
    .upsert(buildCompanyRows(wb.companies), { onConflict: 'slug' })
  if (cErr) throw new Error(`seed companies: ${cErr.message}`)
}
