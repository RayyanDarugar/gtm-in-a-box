import { preparePlaybook, type PreparedContribution } from '@/lib/contribute/playbook-form'
import { normalizeConfidence } from '@/lib/import/normalize'
import type { Candidate } from './schema'

/**
 * Turns one extracted candidate into a playbook row.
 *
 * Status is unconditionally needs_review. An extracted candidate is never
 * born published — no combination of placeholder-free text and a plausible
 * confidence is grounds to skip a human read, because the model is likeliest
 * to fill confidence exactly when the document states a result count, which
 * is precisely when the extraction is most worth checking. Do not make this
 * conditional again: that would let a row the founder never actually read
 * reach getPlaybooksForJtbd and every brief/chat prompt on the strength of
 * the model's own say-so. lib/retrieval/jtbd.ts already excludes
 * needs_review from every prompt, so quarantine is enforced by the data
 * rather than by anyone remembering to set a flag.
 *
 * `confidence` is still normalized and stored below (not discarded) so its
 * enum value prefills the review form — only the status is forced.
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
  // Normalized for storage only — its enum value prefills the review form.
  // It plays no part in the status decision below; see the function comment.
  const confidence = normalizeConfidence(candidate.confidence)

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
    'needs_review',
  )
}
