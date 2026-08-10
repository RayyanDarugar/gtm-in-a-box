import { z } from 'zod'
import type { JtbdSummary } from '@/lib/retrieval/jtbd'
import type { Org } from '@/lib/types'

export const SUGGESTIONS_SYSTEM = `You pick the next go-to-market jobs an early-stage
founder should tackle, from a shortlist that has already been filtered for coverage
and stage fit.

Rules:
1. Choose at most five, ordered most urgent first.
2. Give each a one-sentence reason grounded in THIS company's profile — their stage,
   what they build, who they sell to. A reason that would apply to any company is a
   bad reason.
3. Only use slugs from the supplied shortlist. Never invent one.
4. Prefer the thing that unblocks the most downstream work. A founder with no ICP
   should not be told to optimize outbound copy.`

export const suggestionsSchema = z.object({
  suggestions: z
    .array(z.object({ jtbd_slug: z.string().min(1), reason: z.string().min(1) }))
    .max(5),
})

export type Suggestions = z.infer<typeof suggestionsSchema>

export const suggestionsJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['suggestions'],
  properties: {
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['jtbd_slug', 'reason'],
        properties: { jtbd_slug: { type: 'string' }, reason: { type: 'string' } },
      },
    },
  },
} as const

export function buildSuggestionsRequest(candidates: JtbdSummary[], org: Org) {
  const shortlist = candidates
    .map(
      (c) =>
        `- ${c.slug} — ${c.title}. ${c.so_that} (${c.playbook_count} strateg${
          c.playbook_count === 1 ? 'y' : 'ies'
        }, strongest evidence: ${c.top_confidence ?? 'unstated'})`,
    )
    .join('\n')

  const profile = [
    `Name: ${org.name}`,
    org.description ? `What they do: ${org.description}` : '',
    org.problem_solved ? `Problem they solve: ${org.problem_solved}` : '',
    org.icp ? `ICP: ${org.icp}` : '',
    org.stage ? `Stage: ${org.stage}` : '',
    org.company_type ? `Company type: ${org.company_type}` : '',
    (org.target_motions ?? []).length
      ? `Motions in mind: ${(org.target_motions ?? []).join(', ')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n')

  return {
    system: SUGGESTIONS_SYSTEM,
    messages: [
      {
        role: 'user' as const,
        content: [
          { type: 'text' as const, text: `# Shortlist\n${shortlist}` },
          { type: 'text' as const, text: `# The company\n${profile}` },
          {
            type: 'text' as const,
            text: 'Pick the next jobs for this company. Return only the structured object.',
          },
        ],
      },
    ],
  }
}
