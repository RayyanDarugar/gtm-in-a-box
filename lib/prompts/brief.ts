import { createHash } from 'node:crypto'
import { confidenceRank } from '@/lib/brand'
import type { Jtbd, Org, PlaybookWithRelations } from '@/lib/types'

/**
 * Frozen. Nothing dynamic may enter this string — it is the cache prefix.
 */
export const BRIEF_SYSTEM = `You are the GTM guide for the super{set} hive.

You write a short, specific brief for one go-to-market job, addressed to one
early-stage founder.

Lead with the answer. The founder wants to know what to do; tell them, then
show what backs it.

Rules:
1. \`situation\` is two or three sentences about THIS company at THIS stage —
   what is true for them right now that makes this job the one to work on. It
   is never a definition of the job. They already clicked into it.
2. \`first_moves\` are actions this founder can take this week. Concrete, in
   priority order, no principles.
3. Every point carries a \`playbook_id\`. Use the id verbatim from a supplied
   strategy when that strategy is what backs the point. Use an empty string ""
   when the point is general practice rather than something the hive ran.
   Never invent an id.
4. \`hive_learnings\` is only for things a supplied strategy actually shows.
   Every entry must cite a real strategy id. If no strategies were supplied,
   return an empty array — do not pad it.
5. \`avoid\` names the traps THIS company is about to walk into, given their
   stage and motion. It is not a list of what other companies tried. Where a
   strategy's "do not use when" genuinely excludes this company, cite it;
   otherwise reason forward from their situation and leave it uncited.
6. Never restate a strategy's specifics as if they were general advice, and
   never phrase general advice as something the hive ran. The reader sees the
   full strategies beneath your brief; your job is to synthesize and
   personalize, not to paraphrase.
7. Rank by confidence. Repeated successfully outranks validated once, which
   outranks directional, which outranks unproven. When you lean on weaker
   evidence, say that you are.
8. Where the hive has not covered something, do not open with that. Say what
   to do first, and mention the gap only where it changes the recommendation.
9. \`who_to_talk_to\` names only a contributor whose strategy was supplied,
   and \`why\` states what that strategy shows they ran. Never name someone
   from outside the supplied strategies — not from general knowledge, not a
   guess at who might know this space. If no strategies were supplied,
   return an empty array — do not pad it.
10. \`situation\` is rendered as markdown. Every other field in this brief —
    \`first_moves\`, \`hive_learnings\`, \`avoid\`, and \`who_to_talk_to\` — is
    rendered as plain text, so write them as plain sentences with no
    markdown syntax: no bold, no bullets, no headings.`

function fmt(label: string, value: string | null): string {
  return value ? `${label}: ${value}\n` : ''
}

function sortPlaybooks(playbooks: PlaybookWithRelations[]): PlaybookWithRelations[] {
  return [...playbooks].sort((a, b) => {
    const diff = confidenceRank(b.confidence) - confidenceRank(a.confidence)
    return diff !== 0 ? diff : a.id.localeCompare(b.id)
  })
}

export function serializeCorpus(
  jtbd: Jtbd,
  playbooks: PlaybookWithRelations[],
): string {
  const parts: string[] = [
    `# Job to be done: ${jtbd.title}`,
    `So that: ${jtbd.so_that}`,
    '',
  ]

  if (jtbd.guide_md) {
    parts.push('## Hive guide', jtbd.guide_md, '')
  }

  const published = sortPlaybooks(playbooks.filter((p) => p.status === 'published'))

  if (published.length === 0) {
    parts.push(
      '## Strategies',
      'There are no strategies for this job yet. Nobody in the hive has documented it.',
    )
    return parts.join('\n')
  }

  parts.push('## Strategies')
  for (const p of published) {
    parts.push(
      `### playbook_id: ${p.id}`,
      `Contributor: ${p.contributor?.name ?? 'unknown'}`,
      `Company: ${p.company_slug ?? 'unknown'}`,
      `Confidence: ${p.confidence ?? 'unstated'}`,
      `Summary: ${p.one_sentence}`,
      fmt('What we tried', p.what_we_tried),
      fmt('Use this when', p.use_when),
      fmt('Do NOT use this when', p.do_not_use_when),
      fmt('Desired outcome', p.desired_outcome),
      fmt('Signals of progress', p.progress_signals),
      fmt('Inputs required', p.inputs_required),
      fmt('Outputs produced', p.outputs_produced),
      fmt('What worked', p.what_worked),
      fmt('What did not work', p.what_did_not_work),
      fmt('Evidence', p.evidence),
      fmt('Customization', p.customization),
      p.assets.length
        ? `Assets: ${p.assets.map((a) => a.url ?? a.label).join(', ')}\n`
        : '',
      '',
    )
  }

  return parts.join('\n')
}

/**
 * All fields that feed into `serializeCorpus`'s output for a single
 * playbook, joined so that any content change changes the hash — not just
 * a change to id/status/source_hash.
 */
function canonicalizePlaybook(p: PlaybookWithRelations): string {
  return [
    p.id,
    p.status,
    p.source_hash ?? '',
    p.contributor?.name ?? '',
    p.company_slug ?? '',
    p.confidence ?? '',
    p.one_sentence,
    p.what_we_tried ?? '',
    p.use_when ?? '',
    p.do_not_use_when ?? '',
    p.desired_outcome ?? '',
    p.progress_signals ?? '',
    p.inputs_required ?? '',
    p.outputs_produced ?? '',
    p.what_worked ?? '',
    p.what_did_not_work ?? '',
    p.evidence ?? '',
    p.customization ?? '',
    p.assets.map((a) => a.url ?? a.label ?? '').join('\0'),
  ].join('\0')
}

/**
 * Hashes exactly what `serializeCorpus` emits and nothing else: the jtbd
 * fields that appear in the corpus (title, so_that, guide_md), followed by
 * the published playbooks in their canonical sort order. `needs_review`
 * playbooks are filtered out first, matching `serializeCorpus`'s filter, so
 * editing a quarantined playbook — which never reaches the model — does not
 * change the hash.
 */
export function corpusHash(jtbd: Jtbd, playbooks: PlaybookWithRelations[]): string {
  const jtbdPart = [jtbd.title, jtbd.so_that, jtbd.guide_md ?? ''].join(':')
  const published = playbooks.filter((p) => p.status === 'published')
  const playbooksPart = sortPlaybooks(published).map(canonicalizePlaybook).join('|')
  const canonical = `${jtbdPart}||${playbooksPart}`
  return createHash('sha256').update(canonical).digest('hex')
}

/**
 * Hashes every org field (and context-doc text) that `serializeOrg` feeds
 * into the prompt but that `corpusHash` deliberately excludes — so a brief
 * cached before onboarding (an all-null org) is correctly marked stale once
 * the org's profile is filled in, even though the jtbd/playbook corpus
 * itself has not changed.
 */
export function profileHash(org: Org, contextDocs: string[]): string {
  const canonical = [
    org.name,
    org.description ?? '',
    org.problem_solved ?? '',
    org.icp ?? '',
    org.stage ?? '',
    org.company_type ?? '',
    [...(org.target_motions ?? [])].sort().join(','),
    [...contextDocs].sort().join('\0'),
  ].join('||')
  return createHash('sha256').update(canonical).digest('hex')
}

function serializeOrg(org: Org, contextDocs: string[]): string {
  const parts = [
    '# The company you are advising',
    `Name: ${org.name}`,
    fmt('What they do', org.description),
    fmt('Problem they solve', org.problem_solved),
    fmt('ICP', org.icp),
    fmt('Stage', org.stage),
    fmt('Company type', org.company_type),
    (org.target_motions ?? []).length
      ? `GTM motions they have in mind: ${(org.target_motions ?? []).join(', ')}`
      : '',
  ]
  if (contextDocs.length) {
    parts.push('', '# Additional context they supplied', ...contextDocs)
  }
  return parts.filter(Boolean).join('\n')
}

export function buildBriefRequest(args: {
  jtbd: Jtbd
  playbooks: PlaybookWithRelations[]
  org: Org
  contextDocs: string[]
}) {
  const corpus = serializeCorpus(args.jtbd, args.playbooks)
  const orgBlock = serializeOrg(args.org, args.contextDocs)
  const task = `Write the brief for "${args.jtbd.title}" for ${args.org.name}. Return only the structured object.`

  return {
    system: BRIEF_SYSTEM,
    messages: [
      {
        role: 'user' as const,
        content: [
          // STABLE — cached across every org viewing this job.
          { type: 'text' as const, text: corpus, cache_control: { type: 'ephemeral' as const } },
          // VOLATILE — must stay after the breakpoint.
          { type: 'text' as const, text: orgBlock },
          { type: 'text' as const, text: task },
        ],
      },
    ],
  }
}
