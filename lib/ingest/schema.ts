import { z } from 'zod'

/**
 * One candidate playbook extracted from a document.
 *
 * Every free-text field of `playbookFormSchema` appears here as a string,
 * with three differences:
 *  - `jtbd_slug` replaces the form's `jtbd_id`. The model has no way to know
 *    a database id; the slug is resolved against the real catalog on save.
 *  - `summary` is for the selection card only and is never persisted.
 *  - `confidence` is raw text rather than the enum, so it can hold a
 *    `[NEED FROM YOU]` marker. `normalizeConfidence` converts it on save so
 *    the value round-trips into the review form; it plays no part in
 *    quarantine. Every extraction starts `needs_review` unconditionally
 *    (lib/ingest/to-row.ts) — a marker never had to be the thing enforcing it.
 */
export const candidateSchema = z.object({
  summary: z.string().min(1),
  jtbd_slug: z.string().min(1),
  one_sentence: z.string().min(1),
  what_we_tried: z.string().min(1),
  use_when: z.string().nullable(),
  do_not_use_when: z.string().nullable(),
  desired_outcome: z.string().nullable(),
  progress_signals: z.string().nullable(),
  inputs_required: z.string().nullable(),
  outputs_produced: z.string().nullable(),
  what_worked: z.string().nullable(),
  what_did_not_work: z.string().nullable(),
  evidence: z.string().nullable(),
  confidence: z.string().nullable(),
  customization: z.string().nullable(),
  open_questions: z.string().nullable(),
  assets_raw: z.string().nullable(),
  motions: z.array(z.string()),
})

export type Candidate = z.infer<typeof candidateSchema>

export const candidatesSchema = z.object({ candidates: z.array(candidateSchema) })

const nullableString = { type: ['string', 'null'] } as const
const requiredString = { type: 'string' } as const

/**
 * Hand-written JSON Schema for `output_config.format`. Structured outputs
 * require `additionalProperties: false` on every object and reject length
 * constraints, so `min(1)` lives in Zod only.
 */
export const candidatesJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['candidates'],
  properties: {
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'summary',
          'jtbd_slug',
          'one_sentence',
          'what_we_tried',
          'use_when',
          'do_not_use_when',
          'desired_outcome',
          'progress_signals',
          'inputs_required',
          'outputs_produced',
          'what_worked',
          'what_did_not_work',
          'evidence',
          'confidence',
          'customization',
          'open_questions',
          'assets_raw',
          'motions',
        ],
        properties: {
          summary: requiredString,
          jtbd_slug: requiredString,
          one_sentence: requiredString,
          what_we_tried: requiredString,
          use_when: nullableString,
          do_not_use_when: nullableString,
          desired_outcome: nullableString,
          progress_signals: nullableString,
          inputs_required: nullableString,
          outputs_produced: nullableString,
          what_worked: nullableString,
          what_did_not_work: nullableString,
          evidence: nullableString,
          confidence: nullableString,
          customization: nullableString,
          open_questions: nullableString,
          assets_raw: nullableString,
          motions: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
} as const
