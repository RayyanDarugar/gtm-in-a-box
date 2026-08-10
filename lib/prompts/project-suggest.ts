import type Anthropic from '@anthropic-ai/sdk'
import type { JtbdSummary } from '@/lib/retrieval/jtbd'
import type { Org } from '@/lib/types'

export const PROJECT_SUGGEST_SYSTEM = `You help an early-stage founder turn a go-to-market goal into a short, ordered set of jobs from a fixed library.

Rules:
- Choose ONLY from the job catalog you are given. Never invent a job or an id.
- Return the jobs that genuinely serve THIS goal for THIS company, in the order they should be tackled. Three to six is usually right; fewer is better than padding.
- Prefer jobs with live strategies. A job marked as having no strategies yet is still valid if the goal truly needs it, but it gives the founder nothing to read.
- For each job, give one plain sentence saying why it serves this goal for this company. Reference their actual situation, not generalities. Never restate the job's own description back.
- Do not suggest a job that is already on the board.`

/**
 * The job catalog. Identical for every tenant — this is the cached block, so
 * nothing company-specific may appear here.
 *
 * Sorted by `sort_order` then `id` rather than trusting input order: `jtbd.sort_order`
 * has no unique constraint (`approveProposal` assigns `highest + 1` non-atomically), so
 * two rows can tie and Postgres may then return them in a different order per query. An
 * unsorted catalog would flip between requests, silently dropping the cache hit rate to
 * zero — mirrors `sortPlaybooks`'s id tie-break in lib/prompts/brief.ts.
 */
export function serializeJobCatalog(jtbds: JtbdSummary[]): string {
  const sorted = [...jtbds].sort((a, b) => {
    const diff = a.sort_order - b.sort_order
    return diff !== 0 ? diff : a.id.localeCompare(b.id)
  })
  const lines = sorted.map((j) => {
    const coverage =
      j.playbook_count === 0
        ? 'no strategies yet'
        : `${j.playbook_count} strateg${j.playbook_count === 1 ? 'y' : 'ies'}`
    return `- id: ${j.id}\n  title: ${j.title}\n  so that: ${j.so_that}\n  stage band: ${j.stage_group}\n  coverage: ${coverage}`
  })
  return `# Job catalog\n\n${lines.join('\n\n')}`
}

function serializeOrg(org: Org): string {
  const parts = [
    `Company: ${org.name}`,
    org.description ? `What they do: ${org.description}` : null,
    org.problem_solved ? `Problem solved: ${org.problem_solved}` : null,
    org.icp ? `Who they sell to: ${org.icp}` : null,
    org.stage ? `Stage: ${org.stage}` : null,
    org.company_type ? `Company type: ${org.company_type}` : null,
    org.target_motions?.length ? `Motions in mind: ${org.target_motions.join(', ')}` : null,
  ].filter(Boolean)
  return `# This company\n\n${parts.join('\n')}`
}

function serializeTask(goal: string, existingTasks: { jtbd_id: string | null; title: string }[]): string {
  const board = existingTasks.length
    ? `\n\n# Already on the board — do not suggest these again\n\n${existingTasks
        .map((t) => `- ${t.title}${t.jtbd_id ? ` (id: ${t.jtbd_id})` : ''}`)
        .join('\n')}`
    : ''
  return `# The goal\n\n${goal}${board}\n\nReturn the jobs that serve this goal, in the order to tackle them.`
}

/**
 * Block order is load-bearing: catalog (cached) → org context → goal.
 * Putting anything company-specific before the breakpoint drops the cache hit
 * rate to zero with no error and no failing test.
 */
export function buildProjectSuggestRequest(args: {
  jtbds: JtbdSummary[]
  org: Org
  goal: string
  existingTasks: { jtbd_id: string | null; title: string }[]
}): { system: string; messages: Anthropic.MessageParam[] } {
  return {
    system: PROJECT_SUGGEST_SYSTEM,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text' as const,
            text: serializeJobCatalog(args.jtbds),
            cache_control: { type: 'ephemeral' as const },
          },
          { type: 'text' as const, text: serializeOrg(args.org) },
          { type: 'text' as const, text: serializeTask(args.goal, args.existingTasks) },
        ],
      },
    ],
  }
}

export type SuggestedTask = { jtbd_id: string; title: string; rationale: string }

/**
 * Discriminates a call that reached the model from one that did not.
 * `ok: true` with an empty `tasks` array means the model responded and
 * genuinely had nothing to add. `ok: false` means the response cannot be
 * trusted at all — a failed call, a truncated or missing text block, or
 * unparseable JSON — and must not be reported to the founder as "nothing to
 * suggest."
 */
export type SuggestResult = { ok: true; tasks: SuggestedTask[] } | { ok: false }

/**
 * Ceiling on how many suggestions `validateSuggestions` will return. The system
 * prompt asks for three to six, but a prompt is not an enforcement mechanism — a
 * runaway response must not be able to dump dozens of tasks onto a founder's
 * board in one go. Chosen high enough that it never truncates a well-behaved
 * response.
 */
export const MAX_SUGGESTED_TASKS = 8

/**
 * Turn raw model output into storable tasks.
 *
 * `allowedIds` maps every job id that was actually injected to its title. An id
 * outside that map is dropped — the model does not get to invent a card, and
 * the title is taken from our catalog rather than from the model, which is what
 * makes a stored task title trustworthy.
 *
 * Never throws: malformed output degrades to an empty list. Capped at
 * `MAX_SUGGESTED_TASKS`, preserving the model's order.
 */
export function validateSuggestions(
  raw: unknown,
  allowedIds: Map<string, string>,
  excludeIds: Set<string>,
): SuggestedTask[] {
  if (!raw || typeof raw !== 'object') return []
  const tasks = (raw as { tasks?: unknown }).tasks
  if (!Array.isArray(tasks)) return []

  const seen = new Set<string>()
  const out: SuggestedTask[] = []

  for (const entry of tasks) {
    if (out.length >= MAX_SUGGESTED_TASKS) break
    if (!entry || typeof entry !== 'object') continue
    const { jtbd_id, rationale } = entry as { jtbd_id?: unknown; rationale?: unknown }
    if (typeof jtbd_id !== 'string') continue

    const title = allowedIds.get(jtbd_id)
    if (!title) continue
    if (excludeIds.has(jtbd_id) || seen.has(jtbd_id)) continue

    seen.add(jtbd_id)
    out.push({
      jtbd_id,
      title,
      rationale: typeof rationale === 'string' ? rationale : '',
    })
  }

  return out
}

/**
 * Turn the model's raw text block into a discriminated result. Pure and
 * synchronous — no network call — so this half of `suggestTasks` (see
 * app/(app)/projects/actions.ts) can be exercised directly in tests even
 * though the call itself cannot be.
 *
 * `text` is `undefined` when the response had no text block at all (for
 * example a response that came back as pure tool-use, or was truncated
 * before any text was emitted) — that counts as a failure, same as
 * unparseable JSON.
 */
export function parseSuggestResponse(
  text: string | undefined,
  allowedIds: Map<string, string>,
  excludeIds: Set<string>,
): SuggestResult {
  if (typeof text !== 'string') return { ok: false }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false }
  }
  return { ok: true, tasks: validateSuggestions(parsed, allowedIds, excludeIds) }
}
