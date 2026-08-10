import { z } from 'zod'
import type { Jtbd } from '@/lib/types'

/** Frozen — nothing interpolated. This is a cache prefix. */
export const CLASSIFY_SYSTEM = `You route a founder's go-to-market question to the
job-to-be-done categories whose documented strategies would help answer it.

Rules:
1. Pick at most two categories. Two only when the question genuinely spans both.
2. Pick by what the question is ASKING FOR, not by surface keyword overlap.
3. If no category is a reasonable fit, set no_match true and return an empty list.
   Do not force a weak match — a wrong category injects irrelevant strategies and
   produces a worse answer than admitting the gap.
4. Return only slugs from the supplied catalog. Never invent one.`

export const classifySchema = z.object({
  jtbd_slugs: z.array(z.string()).max(2),
  no_match: z.boolean(),
})

export type Classification = z.infer<typeof classifySchema>

export const classifyJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['jtbd_slugs', 'no_match'],
  properties: {
    jtbd_slugs: { type: 'array', items: { type: 'string' } },
    no_match: { type: 'boolean' },
  },
} as const

export function buildClassifyRequest(jtbds: Jtbd[], question: string) {
  const catalog = jtbds
    .map((j) => `- ${j.slug} — ${j.title}. ${j.so_that}`)
    .join('\n')

  return {
    system: CLASSIFY_SYSTEM,
    messages: [
      {
        role: 'user' as const,
        content: [
          // Stable across every question — cache this.
          {
            type: 'text' as const,
            text: `# Category catalog\n${catalog}`,
            cache_control: { type: 'ephemeral' as const },
          },
          // Volatile.
          { type: 'text' as const, text: `# Question\n${question}` },
        ],
      },
    ],
  }
}

/** Maps model output back to real rows, dropping anything invented. */
export function resolveClassification(c: Classification, jtbds: Jtbd[]): Jtbd[] {
  if (c.no_match) return []
  const bySlug = new Map(jtbds.map((j) => [j.slug, j]))
  const seen = new Set<string>()
  const out: Jtbd[] = []
  for (const slug of c.jtbd_slugs) {
    const j = bySlug.get(slug)
    if (j && !seen.has(slug)) {
      seen.add(slug)
      out.push(j)
    }
  }
  return out
}
