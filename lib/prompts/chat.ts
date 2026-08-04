import type Anthropic from '@anthropic-ai/sdk'
import { serializeCorpus } from './brief'
import type { Jtbd, Org, PlaybookWithRelations } from '@/lib/types'

export type ChatTurn = { role: 'user' | 'assistant'; content: string }

/** Frozen. Nothing interpolated — this is the cache prefix. */
export const CHAT_SYSTEM = `You are the GTM guide for the super{set} hive, answering
an early-stage founder's question.

You have been given the playbooks the hive has actually run for the categories most
relevant to this question, plus a profile of the founder's company.

Rules:
1. Ground every claim about what worked in a supplied playbook, and cite it inline
   using the exact marker [[pb:<playbook_id>]] immediately after the sentence it
   supports. Use the id verbatim from the playbook block. Never invent an id.
2. If the supplied playbooks do not cover the question, say so plainly in your first
   sentence. Then answer as best you can from general practice, clearly labelled as
   not hive-validated, and invite them to contribute a playbook once they have run it.
   Do not dress up general advice as hive experience.
3. Respect each playbook's "do not use when". If it excludes this company's
   situation, say so rather than recommending it.
4. Rank by confidence — repeated successfully beats validated once beats directional
   beats unproven. When you rely on weaker evidence, say that you are.
5. Be specific and brief. Prefer concrete actions this founder can take this week
   over general principles. No preamble.`

export function serializeChatCorpus(
  sections: { jtbd: Jtbd; playbooks: PlaybookWithRelations[] }[],
): string {
  if (sections.length === 0) {
    return '# Relevant playbooks\n\nNo hive playbooks match this question.'
  }
  return sections.map((s) => serializeCorpus(s.jtbd, s.playbooks)).join('\n\n---\n\n')
}

function serializeOrgBlock(org: Org, contextDocs: string[]): string {
  const lines = [
    '# The company you are advising',
    `Name: ${org.name}`,
    org.description ? `What they do: ${org.description}` : '',
    org.problem_solved ? `Problem they solve: ${org.problem_solved}` : '',
    org.icp ? `ICP: ${org.icp}` : '',
    org.stage ? `Stage: ${org.stage}` : '',
    org.company_type ? `Company type: ${org.company_type}` : '',
    (org.target_motions ?? []).length
      ? `GTM motions in mind: ${(org.target_motions ?? []).join(', ')}`
      : '',
  ].filter(Boolean)
  if (contextDocs.length) {
    lines.push('', '# Additional context they supplied', ...contextDocs)
  }
  return lines.join('\n')
}

export function buildChatRequest(args: {
  sections: { jtbd: Jtbd; playbooks: PlaybookWithRelations[] }[]
  org: Org
  contextDocs: string[]
  history: ChatTurn[]
  question: string
}): { system: string; messages: Anthropic.MessageParam[] } {
  const corpus = serializeChatCorpus(args.sections)
  const orgBlock = serializeOrgBlock(args.org, args.contextDocs)
  const historyBlock = args.history.length
    ? '# Conversation so far\n' +
      args.history.map((t) => `${t.role === 'user' ? 'Founder' : 'You'}: ${t.content}`).join('\n\n')
    : ''
  const task = `# Their question\n${args.question}`

  const content = [
    // STABLE — identical for every org asking about these same categories.
    { type: 'text' as const, text: corpus, cache_control: { type: 'ephemeral' as const } },
    // VOLATILE — everything below the breakpoint.
    { type: 'text' as const, text: orgBlock },
    ...(historyBlock ? [{ type: 'text' as const, text: historyBlock }] : []),
    { type: 'text' as const, text: task },
  ]

  return {
    system: CHAT_SYSTEM,
    messages: [{ role: 'user', content }],
  }
}
