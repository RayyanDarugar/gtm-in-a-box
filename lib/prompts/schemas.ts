import { z } from 'zod'

const citedPoint = z.object({
  point: z.string().min(1),
  playbook_id: z.string().min(1),
})

export const briefSchema = z.object({
  what_it_is: z.string().min(1),
  why_now: z.string().min(1),
  hive_learnings: z.array(citedPoint),
  avoid: z.array(citedPoint),
  first_steps: z.array(z.string().min(1)).min(1),
  who_to_talk_to: z.array(
    z.object({ contributor: z.string().min(1), why: z.string().min(1) }),
  ),
})

export type Brief = z.infer<typeof briefSchema>

/**
 * Hand-written JSON Schema for `output_config.format`.
 * Structured outputs require `additionalProperties: false` on every object
 * and do not support string/array length constraints — so `minItems` and
 * `minLength` live only in the Zod schema, which validates the response.
 */
export const briefJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'what_it_is',
    'why_now',
    'hive_learnings',
    'avoid',
    'first_steps',
    'who_to_talk_to',
  ],
  properties: {
    what_it_is: { type: 'string' },
    why_now: { type: 'string' },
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
    first_steps: { type: 'array', items: { type: 'string' } },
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
