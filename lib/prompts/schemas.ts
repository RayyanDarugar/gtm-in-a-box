import { z } from 'zod'

/**
 * A point that may or may not be backed by a hive playbook.
 * `playbook_id: ''` means general practice, not a failed citation — the
 * distinction is what lets the brief lead with advice without dressing
 * general reasoning up as something a named person ran.
 *
 * Deliberately permissive: no `.min(1)` on playbook_id, even for
 * hive_learnings where a citation is conceptually mandatory. Enforcing it
 * here would fail the whole brief over one bullet; sanitizeBriefCitations
 * drops the offending point instead.
 */
const point = z.object({
  point: z.string().min(1),
  playbook_id: z.string(),
})

const move = z.object({
  move: z.string().min(1),
  playbook_id: z.string(),
})

export const briefSchema = z.object({
  situation: z.string().min(1),
  first_moves: z.array(move).min(1),
  hive_learnings: z.array(point),
  avoid: z.array(point),
  who_to_talk_to: z.array(
    z.object({ contributor: z.string().min(1), why: z.string().min(1) }),
  ),
})

export type Brief = z.infer<typeof briefSchema>

/**
 * Validates a cached `briefs.content` row against the current schema before
 * it is served or rendered. `prompt_version` is a human-maintained signal —
 * a cache row can carry a shape the current schema (or BriefPanel) no
 * longer expects even when its version happens to still match, because a
 * schema change and a wording change do not always land in the same commit.
 * Returns null so the caller can fall through to regeneration instead of
 * handing a mismatched shape to a `.map` that assumes it is well-formed.
 */
export function parseCachedBrief(content: unknown): Brief | null {
  const parsed = briefSchema.safeParse(content)
  return parsed.success ? parsed.data : null
}

/**
 * Hand-written JSON Schema for `output_config.format`.
 * Structured outputs require `additionalProperties: false` on every object
 * and do not support string/array length constraints — so `minItems` and
 * `minLength` live only in the Zod schema, which validates the response.
 */
export const briefJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['situation', 'first_moves', 'hive_learnings', 'avoid', 'who_to_talk_to'],
  properties: {
    situation: { type: 'string' },
    first_moves: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['move', 'playbook_id'],
        properties: { move: { type: 'string' }, playbook_id: { type: 'string' } },
      },
    },
    hive_learnings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['point', 'playbook_id'],
        properties: { point: { type: 'string' }, playbook_id: { type: 'string' } },
      },
    },
    avoid: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['point', 'playbook_id'],
        properties: { point: { type: 'string' }, playbook_id: { type: 'string' } },
      },
    },
    who_to_talk_to: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['contributor', 'why'],
        properties: { contributor: { type: 'string' }, why: { type: 'string' } },
      },
    },
  },
} as const

/** Structured output for project suggestions. Every object carries
 *  `additionalProperties: false`; `minItems`/`minLength` are unsupported and
 *  must not appear. */
export const projectSuggestJsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tasks: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          jtbd_id: { type: 'string' },
          rationale: { type: 'string' },
        },
        required: ['jtbd_id', 'rationale'],
      },
    },
  },
  required: ['tasks'],
} as const
