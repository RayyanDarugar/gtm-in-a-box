import { describe, expect, it } from 'vitest'
import { attachUpdates, nextSortOrder, resolveTaskUpdates } from '@/lib/retrieval/projects'
import type { ProjectTaskView, TaskUpdate } from '@/lib/projects/types'

describe('nextSortOrder', () => {
  it('starts at 0 for an empty board', () => {
    expect(nextSortOrder([])).toBe(0)
  })

  it('returns one past the highest, not the count', () => {
    expect(nextSortOrder([{ sort_order: 0 }, { sort_order: 7 }])).toBe(8)
  })

  // Deleting a middle task must not cause the next insert to collide.
  it('is unaffected by gaps', () => {
    expect(nextSortOrder([{ sort_order: 0 }, { sort_order: 99 }])).toBe(100)
  })

  it('tolerates a negative sort_order without going backwards', () => {
    expect(nextSortOrder([{ sort_order: -5 }])).toBe(0)
  })
})

function task(id: string): ProjectTaskView {
  return {
    id,
    project_id: 'p1',
    title: `task ${id}`,
    jtbd_id: null,
    rationale: null,
    status: 'todo',
    source: 'user',
    sort_order: 0,
    completed_at: null,
    created_at: '2026-08-05T00:00:00Z',
    jtbd_slug: null,
  }
}

function update(id: string, taskId: string, at: string): TaskUpdate {
  return { id, task_id: taskId, body: `body ${id}`, created_by: null, created_at: at }
}

describe('attachUpdates', () => {
  it('attaches each update to its own task', () => {
    const out = attachUpdates(
      [task('t1'), task('t2')],
      [update('u1', 't1', '2026-08-01T00:00:00Z'), update('u2', 't2', '2026-08-02T00:00:00Z')],
    )
    expect(out[0].updates.map((u) => u.id)).toEqual(['u1'])
    expect(out[1].updates.map((u) => u.id)).toEqual(['u2'])
  })

  // Callers render `updates` directly; undefined would crash the map.
  it('gives a task with no updates an empty array, not undefined', () => {
    const out = attachUpdates([task('t1')], [])
    expect(out[0].updates).toEqual([])
  })

  it('preserves the order it was given, oldest first', () => {
    const out = attachUpdates(
      [task('t1')],
      [update('u1', 't1', '2026-08-01T00:00:00Z'), update('u2', 't1', '2026-08-03T00:00:00Z')],
    )
    expect(out[0].updates.map((u) => u.id)).toEqual(['u1', 'u2'])
  })

  it('ignores an update whose task is not in the list', () => {
    const out = attachUpdates([task('t1')], [update('u9', 'gone', '2026-08-01T00:00:00Z')])
    expect(out[0].updates).toEqual([])
  })
})

// The pre-migration window: task_updates does not exist yet on a fresh
// deploy, until the owner runs the migration by hand. This is the only thing
// holding that window open, so it is tested against a stubbed error rather
// than a live database.
describe('resolveTaskUpdates', () => {
  it('degrades to an empty log on PGRST205 — PostgREST\'s schema-cache miss', () => {
    const out = resolveTaskUpdates(
      [task('t1')],
      null,
      { code: 'PGRST205', message: "Could not find the table 'public.task_updates' in the schema cache" },
    )
    expect(out).toEqual([{ ...task('t1'), updates: [] }])
  })

  it('degrades to an empty log on 42P01 — Postgres undefined_table after PostgREST resolved it', () => {
    const out = resolveTaskUpdates(
      [task('t1')],
      null,
      { code: '42P01', message: 'relation "task_updates" does not exist' },
    )
    expect(out).toEqual([{ ...task('t1'), updates: [] }])
  })

  it('still throws on any other error code', () => {
    expect(() =>
      resolveTaskUpdates([task('t1')], null, { code: '57014', message: 'canceling statement due to timeout' }),
    ).toThrow('getProjectWithTasks: canceling statement due to timeout')
  })

  it('throws on an error with no code at all', () => {
    expect(() => resolveTaskUpdates([task('t1')], null, { message: 'boom' })).toThrow(
      'getProjectWithTasks: boom',
    )
  })

  it('attaches the rows normally when there is no error', () => {
    const out = resolveTaskUpdates(
      [task('t1')],
      [update('u1', 't1', '2026-08-01T00:00:00Z')],
      null,
    )
    expect(out[0].updates.map((u) => u.id)).toEqual(['u1'])
  })
})
