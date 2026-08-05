import type { SupabaseClient } from '@supabase/supabase-js'
import type { Project, ProjectTaskDetail, ProjectTaskView, TaskUpdate } from '@/lib/projects/types'

/** Projects with their tasks, no progress logs. Used by the list page, which
 *  renders only counts. */
export type ProjectWithTasks = { project: Project; tasks: ProjectTaskView[] }

/** One project with its tasks and each task's log. Used by the detail page. */
export type ProjectDetail = { project: Project; tasks: ProjectTaskDetail[] }

/** One past the highest existing order, never lower than 0. Using the count
 *  instead would collide whenever a task has been deleted. */
export function nextSortOrder(tasks: { sort_order: number }[]): number {
  return tasks.reduce((max, t) => Math.max(max, t.sort_order + 1), 0)
}

const TASK_SELECT = `
  id, project_id, title, jtbd_id, rationale, status, source,
  sort_order, completed_at, created_at,
  jtbd ( slug )
`

function mapTask(row: Record<string, unknown>): ProjectTaskView {
  const jtbd = row.jtbd as { slug?: string } | null
  return {
    id: row.id as string,
    project_id: row.project_id as string,
    title: row.title as string,
    jtbd_id: (row.jtbd_id as string | null) ?? null,
    rationale: (row.rationale as string | null) ?? null,
    status: row.status as ProjectTaskView['status'],
    source: row.source as ProjectTaskView['source'],
    sort_order: row.sort_order as number,
    completed_at: (row.completed_at as string | null) ?? null,
    created_at: row.created_at as string,
    jtbd_slug: jtbd?.slug ?? null,
  }
}

/** All projects for this org, active first. RLS scopes them. Throws. */
export async function getProjects(db: SupabaseClient): Promise<ProjectWithTasks[]> {
  const { data: projects, error } = await db
    .from('projects')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) throw new Error(`getProjects: ${error.message}`)
  if (!projects?.length) return []

  const { data: tasks, error: tErr } = await db
    .from('project_tasks')
    .select(TASK_SELECT)
    .in('project_id', projects.map((p) => p.id as string))
    .order('sort_order')
  if (tErr) throw new Error(`getProjects: ${tErr.message}`)

  const byProject = new Map<string, ProjectTaskView[]>()
  for (const row of tasks ?? []) {
    const t = mapTask(row as Record<string, unknown>)
    byProject.set(t.project_id, [...(byProject.get(t.project_id) ?? []), t])
  }

  return (projects as unknown as Project[]).map((project) => ({
    project,
    tasks: byProject.get(project.id) ?? [],
  }))
}

/** Attach each update to its task, oldest first. A task with no updates gets
 *  an empty array rather than undefined, so callers never branch on it. */
export function attachUpdates(
  tasks: ProjectTaskView[],
  updates: TaskUpdate[],
): ProjectTaskDetail[] {
  const byTask = new Map<string, TaskUpdate[]>()
  for (const u of updates) {
    byTask.set(u.task_id, [...(byTask.get(u.task_id) ?? []), u])
  }
  return tasks.map((t) => ({ ...t, updates: byTask.get(t.id) ?? [] }))
}

/** One project and its tasks, each carrying its progress log, or null when
 *  the id does not resolve under RLS — another org's project is
 *  indistinguishable from one that does not exist, which is the correct
 *  thing to leak. Throws on a query error. */
export async function getProjectWithTasks(
  db: SupabaseClient,
  id: string,
): Promise<ProjectDetail | null> {
  const { data: project, error } = await db
    .from('projects').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(`getProjectWithTasks: ${error.message}`)
  if (!project) return null

  const { data: tasks, error: tErr } = await db
    .from('project_tasks')
    .select(TASK_SELECT)
    .eq('project_id', id)
    .order('sort_order')
  if (tErr) throw new Error(`getProjectWithTasks: ${tErr.message}`)

  const taskViews = (tasks ?? []).map((r) => mapTask(r as Record<string, unknown>))
  if (!taskViews.length) {
    return { project: project as unknown as Project, tasks: [] }
  }

  const { data: updateRows, error: uErr } = await db
    .from('task_updates')
    .select('id, task_id, body, created_by, created_at')
    .in('task_id', taskViews.map((t) => t.id))
    .order('created_at', { ascending: true })
  // TEMPORARY, remove once the task_updates migration has been applied
  // everywhere: there is necessarily a window between this code merging and
  // the owner running that migration by hand, during which task_updates
  // does not exist. Verified live against the real (pre-migration)
  // database: querying a table PostgREST doesn't know about fails at its
  // schema-cache lookup, before the query ever reaches Postgres, with code
  // PGRST205 ("Could not find the table 'public.task_updates' in the schema
  // cache") — NOT the raw Postgres 42P01 (undefined_table), which is what
  // you get from a relation missing *after* PostgREST has resolved it.
  // Matched on that stable PostgREST code, not on message text, so that
  // specific failure degrades to empty logs instead of taking down every
  // non-empty project (and, worse, making completeTask report a failure for
  // a write that already committed). Any other error on this query still
  // throws.
  if (uErr && uErr.code !== 'PGRST205') throw new Error(`getProjectWithTasks: ${uErr.message}`)

  return {
    project: project as unknown as Project,
    tasks: attachUpdates(taskViews, uErr ? [] : (updateRows ?? []) as unknown as TaskUpdate[]),
  }
}
