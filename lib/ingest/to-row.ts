import { preparePlaybook, type PreparedContribution } from '@/lib/contribute/playbook-form'
import { hasPlaceholder, normalizeConfidence } from '@/lib/import/normalize'
import type { Candidate } from './schema'

/**
 * Turns one extracted candidate into a playbook row.
 *
 * The status decision is the spreadsheet importer's, reused verbatim:
 * a placeholder anywhere, or a confidence that does not normalize, means
 * needs_review — which lib/retrieval/jtbd.ts already excludes from every
 * prompt. Because the prompt makes confidence always carry a marker, this
 * means an extraction is quarantined by construction rather than by anyone
 * remembering to set a flag.
 *
 * `summary` is deliberately dropped. It exists to help a human choose from a
 * list and has no meaning once the choice is made.
 */
export function candidateToRow(
  candidate: Candidate,
  jtbdId: string,
  contributorId: string | null,
  companySlug: string | null,
  createdBy: string,
): PreparedContribution {
  const confidence = normalizeConfidence(candidate.confidence)

  const freeText = [
    candidate.one_sentence,
    candidate.what_we_tried,
    candidate.use_when,
    candidate.do_not_use_when,
    candidate.desired_outcome,
    candidate.progress_signals,
    candidate.inputs_required,
    candidate.outputs_produced,
    candidate.what_worked,
    candidate.what_did_not_work,
    candidate.evidence,
    candidate.customization,
    candidate.open_questions,
    candidate.assets_raw,
  ]

  // normalizeConfidence returns needsReview: false for an ABSENT confidence.
  // That is right for the spreadsheet importer, where a blank cell is just a
  // blank cell. It is wrong here: prompt rule 4 requires the model to always
  // write a marker, so a confidence that came back empty means the model
  // ignored the rule — and publishing on the strength of that would defeat the
  // quarantine this whole design rests on. Treat missing as unreviewed.
  const confidenceMissing = !candidate.confidence?.trim()
  const needsReview = confidenceMissing || confidence.needsReview || hasPlaceholder(freeText)

  return preparePlaybook(
    {
      jtbd_id: jtbdId,
      one_sentence: candidate.one_sentence,
      what_we_tried: candidate.what_we_tried,
      use_when: candidate.use_when,
      do_not_use_when: candidate.do_not_use_when,
      desired_outcome: candidate.desired_outcome,
      progress_signals: candidate.progress_signals,
      inputs_required: candidate.inputs_required,
      outputs_produced: candidate.outputs_produced,
      what_worked: candidate.what_worked,
      what_did_not_work: candidate.what_did_not_work,
      evidence: candidate.evidence,
      confidence: confidence.value,
      customization: candidate.customization,
      open_questions: candidate.open_questions,
      assets_raw: candidate.assets_raw,
      motions: candidate.motions,
    },
    jtbdId,
    contributorId,
    companySlug,
    createdBy,
    needsReview ? 'needs_review' : 'published',
  )
}
