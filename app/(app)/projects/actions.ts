'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { getJtbdList } from '@/lib/retrieval/jtbd'
import { getProjectWithTasks, nextSortOrder } from '@/lib/retrieval/projects'
import {
  buildProjectSuggestRequest,
  parseSuggestResponse,
  type SuggestedTask,
  type SuggestResult,
} from '@/lib/prompts/project-suggest'
import { getAnthropicClient, projectSuggestRequestParams } from '@/lib/anthropic'
import { submittedValues } from '@/lib/form-values'
import type { Org } from '@/lib/types'
import type { ActionState } from '@/app/(app)/contribute/actions'

const EXPIRED: ActionState = { error: 'Your session expired. Sign in and try again.' }

/**
 * Ask the model which jobs serve this goal, and return storable tasks.
 *
 * Never throws — a failed suggestion must not lose a project the founder just
 * created. Returns a discriminated `SuggestResult` rather than a bare array
 * so callers can tell "the model had nothing to add" (`ok: true, tasks: []`)
 * apart from "the call never succeeded" (`ok: false`) — a 429, a timeout, a
 * response truncated at `max_tokens`, or unparseable JSON all land on
 * `ok: false`. Callers decide what to tell the founder and whether to log.
 */
async function suggestTasks(args: {
  supabase: Awaited<ReturnType<typeof createServerClient>>
  org: Org
  goal: string
  existingTasks: { jtbd_id: string | null; title: string }[]
}): Promise<SuggestResult> {
  try {
    const jtbds = await getJtbdList(args.supabase)
    if (!jtbds.length) return { ok: true, tasks: [] }

    // The allowlist: only ids we actually injected can come back.
    const allowed = new Map(jtbds.map((j) => [j.id, j.title]))
    const exclude = new Set(
      args.existingTasks.map((t) => t.jtbd_id).filter((id): id is string => Boolean(id)),
    )

    const { system, messages } = buildProjectSuggestRequest({
      jtbds,
      org: args.org,
      goal: args.goal,
      existingTasks: args.existingTasks,
    })

    const res = await getAnthropicClient({
      feature: 'project_suggest',
      surface: 'web',
      orgId: args.org.id,
    })
      .messages.stream(projectSuggestRequestParams({ system, messages }))
      .finalMessage()

    const block = res.content.find((b) => b.type === 'text')
    const text = block && block.type === 'text' ? block.text : undefined
    return parseSuggestResponse(text, allowed, exclude)
  } catch {
    return { ok: false }
  }
}

/**
 * Insert suggested tasks starting at `baseSortOrder`, preserving the model's
 * order. Returns the insert error's message (or `null` on success) alongside
 * the number of rows actually inserted. Shared by every call site so the row
 * shape (and its error handling) cannot drift between them.
 *
 * Uses the no-target `upsert(..., { ignoreDuplicates: true })` form rather
 * than a plain `.insert()`. `suggestTasks` reads the board, calls the model,
 * then inserts — a ten-to-twenty-second window in which two clicks (or a
 * click racing `completeTask`'s re-suggestion) can both decide to suggest the
 * same job. `project_tasks_unique_job` (a *partial* unique index on
 * `(project_id, jtbd_id) where jtbd_id is not null`) exists to catch that,
 * but a plain `.insert()` against it fails the **whole batch** on one
 * collision, losing the genuinely new rows alongside it and surfacing raw
 * Postgres text to the founder.
 *
 * `.upsert(rows, { onConflict: 'project_id,jtbd_id' })` will NOT work here:
 * Postgres only infers a partial index as an ON CONFLICT target when the
 * inference clause repeats the index's `where` predicate exactly, so a plain
 * column-list target raises "no unique or exclusion constraint matching the
 * ON CONFLICT specification". The no-target form — omit `onConflict`
 * entirely — asks PostgREST for `ON CONFLICT DO NOTHING` with no target,
 * which matches the collision against whichever constraint it violates.
 * A conflict then lands as a silently-skipped row, not an error.
 *
 * Chains `.select('id')` so the response body reflects only the rows the
 * `INSERT ... ON CONFLICT DO NOTHING RETURNING ...` actually inserted —
 * without it, a caller has no way to tell "everything landed" from "the
 * loser of a race inserted nothing," and would report a count the board
 * doesn't show.
 */
async function insertSuggestions(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  projectId: string,
  suggested: SuggestedTask[],
  baseSortOrder: number,
): Promise<{ error: string | null; inserted: number }> {
  if (!suggested.length) return { error: null, inserted: 0 }
  const { data, error } = await supabase
    .from('project_tasks')
    .upsert(
      suggested.map((s, i) => ({
        project_id: projectId,
        title: s.title,
        jtbd_id: s.jtbd_id,
        rationale: s.rationale,
        source: 'suggested' as const,
        sort_order: baseSortOrder + i,
      })),
      { ignoreDuplicates: true },
    )
    .select('id')
  return { error: error ? error.message : null, inserted: data?.length ?? 0 }
}

async function loadOrg(supabase: Awaited<ReturnType<typeof createServerClient>>) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: profile } = await supabase
    .from('profiles').select('org_id').eq('id', user.id).maybeSingle()
  if (!profile) return null
  const { data: org } = await supabase
    .from('orgs').select('*').eq('id', profile.org_id).maybeSingle()
  if (!org) return null
  return { user, org: org as unknown as Org }
}

export async function createProject(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const values = submittedValues(formData)
  const goal = String(formData.get('goal') ?? '').trim()
  const targetDate = String(formData.get('target_date') ?? '').trim()

  if (!goal) {
    return { error: 'Some fields need attention.', fieldErrors: { goal: 'Describe what you are trying to achieve.' }, values }
  }

  let projectId: string
  try {
    const supabase = await createServerClient()
    const ctx = await loadOrg(supabase)
    if (!ctx) return { ...EXPIRED, values }

    const { data: created, error } = await supabase
      .from('projects')
      .insert({
        org_id: ctx.org.id,
        goal,
        target_date: targetDate || null,
        created_by: ctx.user.id,
      })
      .select('id')
      .single()
    if (error || !created) return { error: 'Could not create your project. Try again.', values }
    projectId = created.id as string

    const suggested = await suggestTasks({ supabase, org: ctx.org, goal, existingTasks: [] })
    if (suggested.ok) {
      // The project is real either way, so a failed task insert is not worth
      // discarding the founder's goal over — they land on an empty board.
      // But the failure must not vanish silently, same pattern as
      // completeTask/resuggest.
      const insertResult = await insertSuggestions(supabase, projectId, suggested.tasks, 0)
      if (insertResult.error) {
        console.error('createProject: suggestion insert failed', insertResult.error)
      }
    } else {
      // Same reasoning applies to a failed model call: the founder still
      // gets a real project, just with an empty board. But a persistent
      // outage must not vanish silently — it goes to the server logs (same
      // pattern as the insert-failure logging in completeTask/resuggest).
      console.error('createProject: suggestTasks call failed', { projectId })
    }
  } catch {
    return { error: 'Something went wrong creating your project. Try again.', values }
  }

  revalidatePath('/projects', 'layout')
  // Outside the try/catch: redirect() works by throwing NEXT_REDIRECT, and
  // catching it would swallow the navigation and strand the founder on the form.
  redirect(`/projects/${projectId}`)
}

export async function completeTask(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const taskId = String(formData.get('task_id') ?? '').trim()
  const projectId = String(formData.get('project_id') ?? '').trim()
  if (!taskId || !projectId) return { error: 'Missing task. Reload the page.' }

  try {
    const supabase = await createServerClient()
    const ctx = await loadOrg(supabase)
    if (!ctx) return EXPIRED

    const { data: done, error } = await supabase
      .from('project_tasks')
      .update({ status: 'done', completed_at: new Date().toISOString() })
      .eq('id', taskId)
      .eq('project_id', projectId)
      .select('id')
    if (error) return { error: 'Could not update that task. Try again.' }
    if (!done?.length) return { error: 'That task is no longer there. Reload the page.' }

    // Reconsider what is next, now that something has actually moved. This
    // runs in its own try/catch: the task is already marked done, and that is
    // true regardless of what happens next. getProjectWithTasks can still
    // throw here — a transient select failure, or 42P01 during a PostgREST
    // cache reload — and that must not turn a completed write into a
    // reported failure. Not worth failing the whole action over, whether the
    // re-read, the model call, or the insert afterward is what failed. But no
    // failure may vanish silently forever, so all three go to the server logs
    // (same pattern as app/api/brief/[jtbdId]/route.ts).
    try {
      const current = await getProjectWithTasks(supabase, projectId)
      if (current) {
        const suggested = await suggestTasks({
          supabase,
          org: ctx.org,
          goal: current.project.goal,
          existingTasks: current.tasks.map((t) => ({ jtbd_id: t.jtbd_id, title: t.title })),
        })
        if (suggested.ok) {
          const insertResult = await insertSuggestions(
            supabase,
            projectId,
            suggested.tasks,
            nextSortOrder(current.tasks),
          )
          if (insertResult.error) {
            console.error('completeTask: suggestion insert failed', insertResult.error)
          }
        } else {
          console.error('completeTask: suggestTasks call failed', { projectId })
        }
      }
    } catch (err) {
      console.error('completeTask: re-suggestion step failed', err)
    }
  } catch {
    return { error: 'Something went wrong. Try again.' }
  }

  revalidatePath(`/projects/${projectId}`, 'layout')
  return { ok: 'Marked done.' }
}

export async function addTask(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const values = submittedValues(formData)
  const projectId = String(formData.get('project_id') ?? '').trim()
  const title = String(formData.get('title') ?? '').trim()
  if (!projectId) return { error: 'Missing project. Reload the page.', values }
  if (!title) {
    return { error: 'Some fields need attention.', fieldErrors: { title: 'Give the task a name.' }, values }
  }

  try {
    const supabase = await createServerClient()
    const current = await getProjectWithTasks(supabase, projectId)
    if (!current) return { error: 'That project is no longer there.', values }

    const { error } = await supabase.from('project_tasks').insert({
      project_id: projectId,
      title,
      source: 'user' as const,
      sort_order: nextSortOrder(current.tasks),
    })
    if (error) return { error: 'Could not add that task. Try again.', values }
  } catch {
    return { error: 'Something went wrong. Try again.', values }
  }

  revalidatePath(`/projects/${projectId}`, 'layout')
  return { ok: 'Added.' }
}

export async function resuggest(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const projectId = String(formData.get('project_id') ?? '').trim()
  if (!projectId) return { error: 'Missing project. Reload the page.' }

  let added = 0
  try {
    const supabase = await createServerClient()
    const ctx = await loadOrg(supabase)
    if (!ctx) return EXPIRED

    const current = await getProjectWithTasks(supabase, projectId)
    if (!current) return { error: 'That project is no longer there.' }

    const suggested = await suggestTasks({
      supabase,
      org: ctx.org,
      goal: current.project.goal,
      existingTasks: current.tasks.map((t) => ({ jtbd_id: t.jtbd_id, title: t.title })),
    })
    // Distinguish "the model was reached and had nothing to add" from "the
    // call never succeeded" — a 429, a timeout, a truncated or unparseable
    // response. Reporting the latter as calm success leaves a founder with
    // no reason to retry during an outage.
    if (!suggested.ok) return { error: 'Could not reach the model. Try again.' }

    const insertResult = await insertSuggestions(
      supabase,
      projectId,
      suggested.tasks,
      nextSortOrder(current.tasks),
    )
    if (insertResult.error) return { error: 'Could not add the suggestions. Try again.' }
    // Rows a race's loser skipped via ON CONFLICT DO NOTHING are invisible
    // to suggested.tasks.length, so the count comes from what the upsert's
    // own RETURNING actually reported — never what the model merely proposed.
    added = insertResult.inserted
  } catch {
    return { error: 'Something went wrong. Try again.' }
  }

  revalidatePath(`/projects/${projectId}`, 'layout')
  return {
    ok: added ? `Added ${added} suggestion${added === 1 ? '' : 's'}.` : 'Nothing new to suggest right now.',
  }
}

/** Mark a task started. Deliberately does not trigger re-suggestion — the loop
 *  reconsiders on progress, and starting is intent rather than progress. */
export async function startTask(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const taskId = String(formData.get('task_id') ?? '').trim()
  const projectId = String(formData.get('project_id') ?? '').trim()
  if (!taskId || !projectId) return { error: 'Missing task. Reload the page.' }

  try {
    const supabase = await createServerClient()
    const { data, error } = await supabase
      .from('project_tasks')
      .update({ status: 'active' })
      .eq('id', taskId)
      .eq('project_id', projectId)
      .eq('status', 'todo')
      .select('id')
    if (error) return { error: 'Could not start that task. Try again.' }
    if (!data?.length) {
      // The `status = 'todo'` filter means zero rows is ambiguous: gone
      // entirely, or already moved on (most likely: a co-founder already
      // started it). Distinguish them with one more read rather than
      // telling the founder a task that is right there "is no longer there."
      const { data: existing } = await supabase
        .from('project_tasks')
        .select('status')
        .eq('id', taskId)
        .eq('project_id', projectId)
        .maybeSingle()
      if (existing?.status === 'active') return { error: 'That task is already started.' }
      return { error: 'That task is no longer there. Reload the page.' }
    }
  } catch {
    return { error: 'Something went wrong. Try again.' }
  }

  revalidatePath(`/projects/${projectId}`, 'layout')
  return { ok: 'Started.' }
}

/** Append an entry to a task's log. Append-only: nothing is ever edited. */
export async function addUpdate(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const values = submittedValues(formData)
  const taskId = String(formData.get('task_id') ?? '').trim()
  const projectId = String(formData.get('project_id') ?? '').trim()
  const body = String(formData.get('body') ?? '').trim()
  if (!taskId || !projectId) return { error: 'Missing task. Reload the page.', values }
  if (!body) {
    return { error: 'Some fields need attention.', fieldErrors: { body: 'Write what happened.' }, values }
  }

  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { ...EXPIRED, values }

    // RLS scopes task_updates through project_tasks -> projects -> org, so a
    // forged task_id from another org is rejected by the policy, not by us.
    const { error } = await supabase
      .from('task_updates')
      .insert({ task_id: taskId, body, created_by: user.id })
    if (error) return { error: 'Could not save that update. Try again.', values }
  } catch {
    return { error: 'Something went wrong. Try again.', values }
  }

  revalidatePath(`/projects/${projectId}`, 'layout')
  return { ok: 'Added.' }
}

/** Remove a task. Its updates cascade. This exists because a duplicate row was
 *  once unremovable from the UI, which turned a transient bug into permanent
 *  damage. */
export async function deleteTask(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const taskId = String(formData.get('task_id') ?? '').trim()
  const projectId = String(formData.get('project_id') ?? '').trim()
  if (!taskId || !projectId) return { error: 'Missing task. Reload the page.' }

  try {
    const supabase = await createServerClient()
    const { data, error } = await supabase
      .from('project_tasks')
      .delete()
      .eq('id', taskId)
      .eq('project_id', projectId)
      .select('id')
    if (error) return { error: 'Could not remove that task. Try again.' }
    // A delete that matched nothing returns success with zero rows under RLS,
    // so a zero-row result must not be reported as a removal.
    if (!data?.length) return { error: 'That task is no longer there. Reload the page.' }
  } catch {
    return { error: 'Something went wrong. Try again.' }
  }

  revalidatePath(`/projects/${projectId}`, 'layout')
  return { ok: 'Removed.' }
}
