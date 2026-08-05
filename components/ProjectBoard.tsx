'use client'

import { useActionState } from 'react'
import Link from 'next/link'
import { addTask, addUpdate, completeTask, deleteTask, resuggest, startTask } from '@/app/(app)/projects/actions'
import type { ActionState } from '@/app/(app)/contribute/actions'
import { CONTROL } from '@/components/PlaybookForm'
import { defaultValueOf } from '@/lib/form-values'
import type { ProjectTaskDetail } from '@/lib/projects/types'

function TaskRow({ task, projectId }: { task: ProjectTaskDetail; projectId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(completeTask, {})
  const [updateState, updateAction, updatePending] = useActionState<ActionState, FormData>(addUpdate, {})
  const [startState, startAction, startPending] = useActionState<ActionState, FormData>(startTask, {})
  const [deleteState, deleteAction, deletePending] = useActionState<ActionState, FormData>(deleteTask, {})
  const done = task.status === 'done'

  return (
    <li
      className="flex items-start gap-3 rounded-lg border border-[var(--border)] p-4"
      style={{ background: 'var(--surface)' }}
    >
      <form action={action} className="pt-0.5">
        <input type="hidden" name="task_id" value={task.id} />
        <input type="hidden" name="project_id" value={projectId} />
        <button
          type="submit"
          disabled={pending || done}
          aria-label={done ? 'Completed' : `Mark "${task.title}" done`}
          className="flex h-5 w-5 items-center justify-center rounded border border-[var(--border)] text-xs disabled:opacity-60"
          style={done ? { background: 'var(--mint)' } : undefined}
        >
          {done ? '✓' : ''}
        </button>
      </form>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          {task.jtbd_slug ? (
            <Link href={`/library/${task.jtbd_slug}`} className="font-medium underline">
              {task.title}
            </Link>
          ) : (
            <span className="font-medium">{task.title}</span>
          )}
          {task.source === 'suggested' && (
            <span className="font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
              suggested
            </span>
          )}
          {task.status === 'active' && (
            <span className="font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
              in progress
            </span>
          )}
        </div>
        {task.rationale && (
          <p className="mt-1 text-sm text-[var(--ink-muted)]">{task.rationale}</p>
        )}
        {state.error && <p role="alert" className="mt-1 text-sm text-red-600">{state.error}</p>}

        {task.updates.length > 0 && (
          <ul className="mt-2 flex flex-col gap-2">
            {task.updates.map((u) => (
              <li key={u.id} className="text-sm">
                <span className="block font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
                  {new Date(u.created_at).toLocaleDateString()}
                </span>
                {u.body}
              </li>
            ))}
          </ul>
        )}

        <form action={updateAction} className="mt-2">
          <input type="hidden" name="task_id" value={task.id} />
          <input type="hidden" name="project_id" value={projectId} />
          <textarea
            name="body"
            rows={2}
            defaultValue={defaultValueOf(updateState.values, 'body')}
            placeholder="Add an update…"
            aria-label={`Add an update to "${task.title}"`}
            className={`w-full text-sm ${CONTROL}`}
          />
          <button
            type="submit"
            disabled={updatePending}
            className="mt-1 rounded px-3 py-1 text-sm font-medium text-white disabled:opacity-50"
            style={{ background: 'var(--navy)' }}
          >
            Add update
          </button>
          {updateState.fieldErrors?.body && (
            <p role="alert" className="mt-1 text-sm text-red-600">{updateState.fieldErrors.body}</p>
          )}
          {updateState.error && (
            <p role="alert" className="mt-1 text-sm text-red-600">{updateState.error}</p>
          )}
        </form>

        <div className="mt-2 flex items-center gap-3">
          {task.status === 'todo' && (
            <form action={startAction}>
              <input type="hidden" name="task_id" value={task.id} />
              <input type="hidden" name="project_id" value={projectId} />
              <button
                type="submit"
                disabled={startPending}
                aria-label={`Start "${task.title}"`}
                className="text-sm underline disabled:opacity-50"
              >
                Start this
              </button>
            </form>
          )}
          <form action={deleteAction}>
            <input type="hidden" name="task_id" value={task.id} />
            <input type="hidden" name="project_id" value={projectId} />
            <button
              type="submit"
              disabled={deletePending}
              aria-label={`Remove "${task.title}"`}
              className="text-sm underline disabled:opacity-50"
            >
              Remove
            </button>
          </form>
        </div>
        {startState.error && <p role="alert" className="mt-1 text-sm text-red-600">{startState.error}</p>}
        {deleteState.error && <p role="alert" className="mt-1 text-sm text-red-600">{deleteState.error}</p>}
      </div>
    </li>
  )
}

function AddTask({ projectId }: { projectId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(addTask, {})
  return (
    <form action={action} className="mt-4 flex gap-2">
      <input type="hidden" name="project_id" value={projectId} />
      <input
        name="title"
        placeholder="Add your own step…"
        aria-label="Add your own step"
        defaultValue={defaultValueOf(state.values, 'title')}
        className={`flex-1 ${CONTROL}`}
      />
      <button
        type="submit"
        disabled={pending}
        className="rounded px-4 text-sm font-medium text-white disabled:opacity-50"
        style={{ background: 'var(--navy)' }}
      >
        Add
      </button>
      {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
    </form>
  )
}

function Resuggest({ projectId }: { projectId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(resuggest, {})
  return (
    <form action={action} className="mt-6">
      <input type="hidden" name="project_id" value={projectId} />
      <button type="submit" disabled={pending} className="text-sm underline disabled:opacity-50">
        {pending ? 'Thinking…' : 'Suggest what else would help →'}
      </button>
      {state.ok && <p className="mt-2 text-sm text-[var(--ink-muted)]">{state.ok}</p>}
      {state.error && <p role="alert" className="mt-2 text-sm text-red-600">{state.error}</p>}
    </form>
  )
}

export function ProjectBoard({
  projectId,
  tasks,
}: {
  projectId: string
  tasks: ProjectTaskDetail[]
}) {
  const open = tasks.filter((t) => t.status !== 'done')
  const done = tasks.filter((t) => t.status === 'done')

  return (
    <div>
      {tasks.length === 0 && (
        <p className="text-[var(--ink-muted)]">
          Nothing here yet. Add a step, or ask for suggestions below.
        </p>
      )}

      <ul className="flex flex-col gap-3">
        {open.map((t) => (
          <TaskRow key={t.id} task={t} projectId={projectId} />
        ))}
      </ul>

      <AddTask projectId={projectId} />

      {done.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
            Done ({done.length})
          </h2>
          <ul className="flex flex-col gap-3 opacity-60">
            {done.map((t) => (
              <TaskRow key={t.id} task={t} projectId={projectId} />
            ))}
          </ul>
        </section>
      )}

      <Resuggest projectId={projectId} />
    </div>
  )
}
