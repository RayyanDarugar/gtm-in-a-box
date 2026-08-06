import { MOTIONS, type Jtbd } from '@/lib/types'

/** Frozen — nothing interpolated. This is a cache prefix. */
export const INGEST_SYSTEM = `You read a document a founder has given you and pull out the
go-to-market plays it describes, so they can contribute them to the hive without
retyping everything from memory.

A play is something they actually did, with an outcome. Not a plan, not an
intention, not an idea someone floated. If the document describes three separate
things they tried, return three candidates. If it describes none, return an empty
list — that is a normal answer, not a failure.

Rules:
1. Ground every field in the document. You are extracting, not advising. If the
   document does not say it, do not write it.
2. \`one_sentence\` and \`what_we_tried\` must come from the document. If you cannot
   fill both from what you were given, this is not a play — leave it out entirely
   rather than emitting a thin candidate. \`one_sentence\` becomes the playbook's
   title everywhere it is read, so write it as a title: what they did and what
   it was for, in one plain clause. Not a recap of how it went.
3. Where the document gestures at something without stating it, write
   "[NEED FROM YOU] " followed by exactly what is missing. Where the document is
   simply silent on a field, use null. Do not mark every empty field — a founder
   facing twelve markers will abandon the draft.
4. \`confidence\` is ALWAYS "[NEED FROM YOU] " plus a short question about how many
   times they have run this. Whether a play was unproven, directional, validated
   once, or repeated successfully is a claim about their own results. Documents
   rarely state it and you must never guess it.
5. \`jtbd_slug\` must be a slug from the supplied catalog, verbatim. Pick by what
   the play is FOR, not by keyword overlap. Never invent a slug.
6. \`summary\` names the play in AT MOST EIGHT WORDS, shown in a list so they can
   decide whether to keep it at a glance. Name the tactic, not the story: no
   outcome, no caveat, no person or company names, no "though ..." clause.
   "Stack-first prospecting over keyword search" is right. "Outbound experiment"
   is too vague to choose by; "Grace's hands-on approach landed a design partner,
   though the product was not ready" is a headline, not a name.
7. \`motions\` are go-to-market motion slugs the play belongs to. Use only slugs
   from the supplied catalog, and an empty array when none clearly apply.
8. Quote numbers exactly as the document gives them. Never round, never
   extrapolate, and never convert a vague claim into a figure.`

/**
 * Both catalogs live in the cached block. The job list changes only when a
 * category is added, and MOTIONS is a compile-time constant — so this prefix
 * is identical for every user and every upload, which is the whole point of
 * putting the breakpoint here.
 */
function serializeCatalog(jtbds: Jtbd[]): string {
  const categories = jtbds.map((j) => `- ${j.slug} — ${j.title}. ${j.so_that}`).join('\n')
  const motions = MOTIONS.map((m) => `- ${m.slug} — ${m.label}`).join('\n')
  return `# Job categories\n\n${categories}\n\n# Motions\n\n${motions}`
}

export function buildIngestRequest(jtbds: Jtbd[], document: string) {
  return {
    system: INGEST_SYSTEM,
    messages: [
      {
        role: 'user' as const,
        content: [
          // STABLE — identical for every user and every upload. Cache this.
          {
            type: 'text' as const,
            text: serializeCatalog(jtbds),
            cache_control: { type: 'ephemeral' as const },
          },
          // VOLATILE — must stay after the breakpoint.
          { type: 'text' as const, text: `# Document\n\n${document}` },
          {
            type: 'text' as const,
            text: 'Return the plays this document describes. Return only the structured object.',
          },
        ],
      },
    ],
  }
}
