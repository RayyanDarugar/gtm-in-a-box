import type { SupabaseClient } from '@supabase/supabase-js'
import type { Confidence, MotionSlug, PlaybookStatus } from '@/lib/types'
import type { RawPlaybook } from './read-xlsx'
import { UNCATEGORIZED_SLUG } from './seed'
import {
  extractAssets,
  hasPlaceholder,
  normalizeConfidence,
  normalizeName,
  rowHash,
  slugify,
  splitMotions,
  type AssetKind,
} from './normalize'

export interface PreparedPlaybook {
  row: {
    source: 'sheet'
    source_hash: string
    status: PlaybookStatus
    company_slug: string | null
    jtbd_id: string
    motion_raw: string | null
    one_sentence: string
    what_we_tried: string | null
    use_when: string | null
    do_not_use_when: string | null
    desired_outcome: string | null
    progress_signals: string | null
    inputs_required: string | null
    outputs_produced: string | null
    what_worked: string | null
    what_did_not_work: string | null
    evidence: string | null
    confidence: Confidence | null
    customization: string | null
    owner_reviewed: string | null
    open_questions: string | null
  }
  motions: MotionSlug[]
  assets: { url: string | null; label: string; kind: AssetKind }[]
  contributorName: string
  contributorDisplayName: string
}

export function buildPlaybookRow(
  raw: RawPlaybook,
  jtbdBySlug: Map<string, string>,
): PreparedPlaybook {
  const slug = slugify(raw.jtbd ?? '')
  const jtbdId = jtbdBySlug.get(slug) ?? jtbdBySlug.get(UNCATEGORIZED_SLUG)
  if (!jtbdId) {
    throw new Error(
      `No JTBD id for "${raw.jtbd}" and no uncategorized fallback seeded.`,
    )
  }

  const confidence = normalizeConfidence(raw.confidence)
  const allValues = Object.values(raw) as (string | null)[]
  const needsReview = confidence.needsReview || hasPlaceholder(allValues)

  return {
    row: {
      source: 'sheet',
      source_hash: rowHash(allValues),
      status: needsReview ? 'needs_review' : 'published',
      company_slug: raw.company_id,
      jtbd_id: jtbdId,
      motion_raw: raw.motion,
      one_sentence: raw.one_sentence ?? '(no summary provided)',
      what_we_tried: raw.what_we_tried,
      use_when: raw.use_when,
      do_not_use_when: raw.do_not_use_when,
      desired_outcome: raw.desired_outcome,
      progress_signals: raw.progress_signals,
      inputs_required: raw.inputs_required,
      outputs_produced: raw.outputs_produced,
      what_worked: raw.what_worked,
      what_did_not_work: raw.what_did_not_work,
      evidence: raw.evidence,
      confidence: confidence.value,
      customization: raw.customization,
      owner_reviewed: raw.owner_reviewed,
      open_questions: raw.open_questions,
    },
    motions: splitMotions(raw.motion),
    assets: extractAssets(raw.assets),
    contributorName: normalizeName(raw.name),
    contributorDisplayName: (raw.name ?? '').trim(),
  }
}

/**
 * Given the sheet-sourced hashes currently in the table and the hashes about
 * to be imported, returns the existing hashes that no longer appear in the
 * incoming set — i.e. the rows a straight upsert would orphan because their
 * content (and therefore their hash) changed underneath them.
 *
 * If the incoming set is empty, returns an empty array to prevent accidental
 * deletion of all playbooks (e.g., when pointing at the wrong file).
 */
export function hashesToDelete(
  existingHashes: string[],
  incomingHashes: string[],
): string[] {
  // Empty incoming set means empty import; never delete anything.
  if (incomingHashes.length === 0) {
    return []
  }
  const incoming = new Set(incomingHashes)
  return existingHashes.filter((h) => !incoming.has(h))
}

export async function importPlaybooks(
  db: SupabaseClient,
  raws: RawPlaybook[],
): Promise<{ inserted: number; updated: number; needsReview: number; deleted: number }> {
  // Published only: a proposed category must never collect sheet playbooks —
  // they would be filed under a row the library, chat, and briefs all filter
  // out, and disappear with no error anywhere.
  const { data: jtbdRows, error: jErr } = await db
    .from('jtbd')
    .select('id, slug')
    .eq('status', 'published')
  if (jErr) throw new Error(`load jtbd: ${jErr.message}`)
  const jtbdBySlug = new Map<string, string>(
    (jtbdRows ?? []).map((r) => [r.slug as string, r.id as string]),
  )

  const prepared = raws.map((r) => buildPlaybookRow(r, jtbdBySlug))

  // ---- contributors ----
  const uniqueContributors = new Map<string, string>()
  for (const p of prepared) {
    if (p.contributorName) uniqueContributors.set(p.contributorName, p.contributorDisplayName)
  }
  const contributorRows = [...uniqueContributors].map(([normalized, display]) => ({
    normalized_name: normalized,
    name: display,
  }))
  if (contributorRows.length) {
    const { error } = await db
      .from('contributors')
      .upsert(contributorRows, { onConflict: 'normalized_name' })
    if (error) throw new Error(`upsert contributors: ${error.message}`)
  }
  const { data: contribRows, error: cErr } = await db
    .from('contributors')
    .select('id, normalized_name')
  if (cErr) throw new Error(`load contributors: ${cErr.message}`)
  const contributorIds = new Map<string, string>(
    (contribRows ?? []).map((r) => [r.normalized_name as string, r.id as string]),
  )

  // ---- existing hashes, to report inserted vs updated ----
  const { data: existing, error: eErr } = await db
    .from('playbooks')
    .select('source_hash')
    .eq('source', 'sheet')
  if (eErr) throw new Error(`load existing: ${eErr.message}`)
  const existingHashes = new Set((existing ?? []).map((r) => r.source_hash as string))

  const rows = prepared.map((p) => ({
    ...p.row,
    contributor_id: contributorIds.get(p.contributorName) ?? null,
    updated_at: new Date().toISOString(),
  }))

  const { data: upserted, error: uErr } = await db
    .from('playbooks')
    .upsert(rows, { onConflict: 'source_hash' })
    .select('id, source_hash')
  if (uErr) throw new Error(`upsert playbooks: ${uErr.message}`)

  const idByHash = new Map<string, string>(
    (upserted ?? []).map((r) => [r.source_hash as string, r.id as string]),
  )

  // ---- reconciliation: remove sheet rows the upsert orphaned ----
  // A row's source_hash changes whenever its content changes, so an edited
  // row upserts as a new insert and leaves its old hash behind. Delete every
  // sheet-sourced hash that is not in this import's incoming set. `assets`
  // and `playbook_motions` cascade on delete, so no manual cleanup needed.
  // in_app playbooks are never touched — this only ever filters on
  // source = 'sheet'.
  const incomingHashes = prepared.map((p) => p.row.source_hash)
  const staleHashes = hashesToDelete([...existingHashes], incomingHashes)
  let deleted = 0
  // Skip reconciliation delete entirely if incoming set is empty.
  if (incomingHashes.length > 0 && staleHashes.length > 0) {
    const { error: rErr } = await db
      .from('playbooks')
      .delete()
      .eq('source', 'sheet')
      .not('source_hash', 'in', `(${incomingHashes.map((h) => `"${h}"`).join(',')})`)
    if (rErr) throw new Error(`reconcile stale playbooks: ${rErr.message}`)
    deleted = staleHashes.length
  }

  // ---- child rows: delete then reinsert, so re-running is exact ----
  const playbookIds = [...idByHash.values()]
  if (playbookIds.length) {
    const { error: dmErr } = await db
      .from('playbook_motions')
      .delete()
      .in('playbook_id', playbookIds)
    if (dmErr) throw new Error(`delete playbook_motions: ${dmErr.message}`)

    const { error: daErr } = await db
      .from('assets')
      .delete()
      .in('playbook_id', playbookIds)
    if (daErr) throw new Error(`delete assets: ${daErr.message}`)
  }

  const motionRows = prepared.flatMap((p) => {
    const id = idByHash.get(p.row.source_hash)
    if (!id) return []
    return p.motions.map((m) => ({ playbook_id: id, motion_slug: m }))
  })
  if (motionRows.length) {
    const { error } = await db.from('playbook_motions').insert(motionRows)
    if (error) throw new Error(`insert playbook_motions: ${error.message}`)
  }

  const assetRows = prepared.flatMap((p) => {
    const id = idByHash.get(p.row.source_hash)
    if (!id) return []
    return p.assets.map((a) => ({ playbook_id: id, ...a }))
  })
  if (assetRows.length) {
    const { error } = await db.from('assets').insert(assetRows)
    if (error) throw new Error(`insert assets: ${error.message}`)
  }

  const inserted = prepared.filter((p) => !existingHashes.has(p.row.source_hash)).length
  return {
    inserted,
    updated: prepared.length - inserted,
    deleted,
    needsReview: prepared.filter((p) => p.row.status === 'needs_review').length,
  }
}
