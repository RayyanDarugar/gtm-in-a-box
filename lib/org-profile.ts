import {
  COMPANY_TYPES,
  MOTIONS,
  STAGES,
  type CompanyType,
  type MotionSlug,
  type Stage,
} from './types'

export interface OnboardingInput {
  description: string | null
  problem_solved: string | null
  icp: string | null
  stage: Stage | null
  company_type: CompanyType | null
  target_motions: MotionSlug[]
}

function text(form: FormData, key: string): string | null {
  const raw = form.get(key)
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  return trimmed.length ? trimmed : null
}

export function parseOnboarding(form: FormData): OnboardingInput {
  const stageRaw = text(form, 'stage')
  const typeRaw = text(form, 'company_type')
  const validMotions = new Set(MOTIONS.map((m) => m.slug))

  return {
    description: text(form, 'description'),
    problem_solved: text(form, 'problem_solved'),
    icp: text(form, 'icp'),
    stage: STAGES.some((s) => s.value === stageRaw) ? (stageRaw as Stage) : null,
    company_type: COMPANY_TYPES.some((c) => c.value === typeRaw)
      ? (typeRaw as CompanyType)
      : null,
    target_motions: form
      .getAll('target_motions')
      .filter((v): v is string => typeof v === 'string')
      .filter((v) => validMotions.has(v as MotionSlug)) as MotionSlug[],
  }
}

export type CompanySettingsInput = OnboardingInput & { name: string }

/** Same fields as onboarding, plus the company name — editable any time from
 *  `/team`, unlike onboarding which only runs once at sign-up. `name`
 *  comes back trimmed but unvalidated; the caller rejects it empty. */
export function parseCompanySettings(form: FormData): CompanySettingsInput {
  return { name: text(form, 'name') ?? '', ...parseOnboarding(form) }
}
