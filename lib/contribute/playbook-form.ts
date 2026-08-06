import { z } from 'zod'
import { extractAssets, type AssetKind } from '@/lib/import/normalize'
import { MOTIONS, type Confidence, type MotionSlug, type PlaybookStatus } from '@/lib/types'

const CONFIDENCE_VALUES = [
  'unproven',
  'directional',
  'validated_once',
  'repeated_successfully',
] as const

export const playbookFormSchema = z.object({
  // Messages are user-facing: these three are the only reachable failures on
  // this form, and zod's defaults ("Too small: expected string to have >=1
  // characters") are not something to show a founder mid-contribution.
  jtbd_id: z.string().min(1, 'Choose the job this playbook belongs to.'),
  one_sentence: z.string().min(1, 'Sum it up in one sentence — this becomes the card title.'),
  what_we_tried: z
    .string()
    .min(1, 'Tell us what you actually did — this is the most useful field in the form.'),
  use_when: z.string().nullable(),
  do_not_use_when: z.string().nullable(),
  desired_outcome: z.string().nullable(),
  progress_signals: z.string().nullable(),
  inputs_required: z.string().nullable(),
  outputs_produced: z.string().nullable(),
  what_worked: z.string().nullable(),
  what_did_not_work: z.string().nullable(),
  evidence: z.string().nullable(),
  confidence: z
    .enum(CONFIDENCE_VALUES, { error: 'Pick one of the four confidence levels.' })
    .nullable(),
  customization: z.string().nullable(),
  open_questions: z.string().nullable(),
  assets_raw: z.string().nullable(),
  motions: z.array(z.string()),
})

export type PlaybookFormInput = z.infer<typeof playbookFormSchema>

function text(form: FormData, key: string): string | null {
  const raw = form.get(key)
  if (typeof raw !== 'string') return null
  const t = raw.trim()
  return t.length ? t : null
}

export function parsePlaybookForm(
  form: FormData,
): { ok: true; value: PlaybookFormInput } | { ok: false; errors: Record<string, string> } {
  const validMotions = new Set(MOTIONS.map((m) => m.slug))
  const candidate = {
    jtbd_id: text(form, 'jtbd_id') ?? '',
    one_sentence: text(form, 'one_sentence') ?? '',
    what_we_tried: text(form, 'what_we_tried') ?? '',
    use_when: text(form, 'use_when'),
    do_not_use_when: text(form, 'do_not_use_when'),
    desired_outcome: text(form, 'desired_outcome'),
    progress_signals: text(form, 'progress_signals'),
    inputs_required: text(form, 'inputs_required'),
    outputs_produced: text(form, 'outputs_produced'),
    what_worked: text(form, 'what_worked'),
    what_did_not_work: text(form, 'what_did_not_work'),
    evidence: text(form, 'evidence'),
    confidence: text(form, 'confidence'),
    customization: text(form, 'customization'),
    open_questions: text(form, 'open_questions'),
    assets_raw: text(form, 'assets'),
    motions: form
      .getAll('motions')
      .filter((v): v is string => typeof v === 'string')
      .filter((v) => validMotions.has(v as MotionSlug)),
  }

  const parsed = playbookFormSchema.safeParse(candidate)
  if (parsed.success) return { ok: true, value: parsed.data }

  const errors: Record<string, string> = {}
  for (const issue of parsed.error.issues) {
    const key = String(issue.path[0] ?? 'form')
    if (!errors[key]) errors[key] = issue.message
  }
  return { ok: false, errors }
}

export interface PreparedContribution {
  row: {
    source: 'in_app'
    source_hash: null
    status: PlaybookStatus
    visibility: string
    contributor_id: string | null
    company_slug: string | null
    jtbd_id: string
    created_by: string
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
}

export function preparePlaybook(
  input: PlaybookFormInput,
  jtbdId: string,
  contributorId: string | null,
  companySlug: string | null,
  createdBy: string,
  status: PlaybookStatus = 'published',
): PreparedContribution {
  return {
    row: {
      source: 'in_app',
      source_hash: null,
      status,
      visibility: 'public',
      contributor_id: contributorId,
      company_slug: companySlug,
      jtbd_id: jtbdId,
      created_by: createdBy,
      motion_raw: input.motions.length ? input.motions.join(', ') : null,
      one_sentence: input.one_sentence,
      what_we_tried: input.what_we_tried,
      use_when: input.use_when,
      do_not_use_when: input.do_not_use_when,
      desired_outcome: input.desired_outcome,
      progress_signals: input.progress_signals,
      inputs_required: input.inputs_required,
      outputs_produced: input.outputs_produced,
      what_worked: input.what_worked,
      what_did_not_work: input.what_did_not_work,
      evidence: input.evidence,
      confidence: input.confidence,
      customization: input.customization,
      owner_reviewed: null,
      open_questions: input.open_questions,
    },
    motions: input.motions as MotionSlug[],
    assets: extractAssets(input.assets_raw),
  }
}
