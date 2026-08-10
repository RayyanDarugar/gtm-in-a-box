export type { Confidence } from './brand'
import type { Confidence } from './brand'

export type Stage =
  | 'pre_idea_concept'
  | 'early_build_prelaunch'
  | 'launched_early_traction'
  | 'scaling'

export type CompanyType = 'b2b_saas' | 'consumer' | 'dev_tool_infra' | 'other'

export type PlaybookStatus = 'published' | 'needs_review'

export type MotionSlug =
  | 'inbound-content-led'
  | 'outbound-sales-led'
  | 'founder-sales-led'
  | 'plg-self-serve'
  | 'channel-partnership-led'
  | 'event-field-marketing'
  | 'internal-enablement-ops'
  | 'foundational'
  | 'all'
  | 'other'

export const MOTIONS: { slug: MotionSlug; label: string }[] = [
  { slug: 'inbound-content-led', label: 'Inbound / Content-led' },
  { slug: 'outbound-sales-led', label: 'Outbound / Sales-led' },
  { slug: 'founder-sales-led', label: 'Founder-Sales-led' },
  { slug: 'plg-self-serve', label: 'PLG / Self-Serve' },
  { slug: 'channel-partnership-led', label: 'Channel / Partnership-led' },
  { slug: 'event-field-marketing', label: 'Event / Field marketing' },
  { slug: 'internal-enablement-ops', label: 'Internal enablement / ops' },
  { slug: 'foundational', label: 'Foundational' },
  { slug: 'all', label: 'All motions' },
  { slug: 'other', label: 'Other' },
]

export const STAGES: { value: Stage; label: string }[] = [
  { value: 'pre_idea_concept', label: 'Pre-Idea / Concept' },
  { value: 'early_build_prelaunch', label: 'Early Build (pre-launch)' },
  { value: 'launched_early_traction', label: 'Launched / Early Traction' },
  { value: 'scaling', label: 'Scaling' },
]

export const COMPANY_TYPES: { value: CompanyType; label: string }[] = [
  { value: 'b2b_saas', label: 'B2B SaaS' },
  { value: 'consumer', label: 'Consumer' },
  { value: 'dev_tool_infra', label: 'Dev Tool / Infra' },
  { value: 'other', label: 'Other' },
]

export interface Jtbd {
  id: string
  slug: string
  title: string
  so_that: string
  stage_group: string
  sort_order: number
  guide_md: string | null
}

export interface Asset {
  id: string
  playbook_id: string
  url: string | null
  label: string | null
  kind: 'tool' | 'repo' | 'template' | 'doc' | 'site'
}

export interface Contributor {
  id: string
  name: string
  normalized_name: string
  email: string | null
  bio: string | null
}

export interface Playbook {
  id: string
  source: 'sheet' | 'in_app'
  source_hash: string | null
  status: PlaybookStatus
  visibility: string
  contributor_id: string | null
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

/** A playbook joined with the display data a prompt or card needs. */
export interface PlaybookWithRelations extends Playbook {
  contributor: Contributor | null
  assets: Asset[]
  motions: MotionSlug[]
}

export interface Tool {
  id: string
  name: string
  normalized_name: string
  link: string | null
  category: string
  created_at: string
}

export interface ToolReview {
  id: string
  tool_id: string
  /** The profile that wrote it, so the card can offer a delete on your own
   *  review. Goes null if that profile is later deleted, which is why nothing
   *  may treat a null as "mine". */
  created_by: string | null
  contributor: Contributor | null
  rating: number
  use_case: string | null
  good_for: string | null
  bad_for: string | null
  tips_and_tricks: string | null
  created_at: string
}

/** A tool joined with its reviews and the rating stats derived from them. */
export interface ToolWithReviews extends Tool {
  reviews: ToolReview[]
  avgRating: number | null
  reviewCount: number
}

export interface Org {
  id: string
  name: string
  slug: string
  description: string | null
  problem_solved: string | null
  icp: string | null
  stage: Stage | null
  company_type: CompanyType | null
  target_motions: string[] | null
  invite_code: string
}
