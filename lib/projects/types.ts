export type ProjectStatus = 'active' | 'done' | 'abandoned'
export type TaskStatus = 'todo' | 'active' | 'done'
export type TaskSource = 'suggested' | 'user'

export type Project = {
  id: string
  org_id: string
  goal: string
  target_date: string | null
  status: ProjectStatus
  created_by: string | null
  created_at: string
}

export type ProjectTask = {
  id: string
  project_id: string
  title: string
  jtbd_id: string | null
  rationale: string | null
  status: TaskStatus
  source: TaskSource
  sort_order: number
  completed_at: string | null
  created_at: string
}

/** A task plus the slug of its linked job, for deep-linking into the library. */
export type ProjectTaskView = ProjectTask & { jtbd_slug: string | null }

/** One entry in a task's progress log. Append-only — never edited. */
export type TaskUpdate = {
  id: string
  task_id: string
  body: string
  created_by: string | null
  created_at: string
}

/** A task, its linked job's slug, and its progress log oldest-first. */
export type ProjectTaskDetail = ProjectTaskView & { updates: TaskUpdate[] }
