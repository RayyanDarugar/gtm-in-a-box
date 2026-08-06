import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { getProjects, type ProjectWithTasks } from '@/lib/retrieval/projects'
import { ScopeToggle } from '@/components/ScopeToggle'
import { resolveScope } from '@/lib/view-scope'

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string }>
}) {
  const scope = resolveScope((await searchParams).scope)
  const supabase = await createServerClient()

  const { data: { user } } = await supabase.auth.getUser()

  let projects: ProjectWithTasks[]
  try {
    projects = await getProjects(supabase, scope === 'mine' && user ? { createdBy: user.id } : {})
  } catch {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <p className="text-[var(--ink-muted)]">Could not load your projects right now.</p>
      </main>
    )
  }

  const active = projects.filter((p) => p.project.status === 'active')
  const rest = projects.filter((p) => p.project.status !== 'active')

  return (
    <main className="mx-auto max-w-3xl p-8">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-5xl font-semibold">Projects</h1>
          <p className="mt-3 text-[var(--ink-muted)]">
            What the company is working on, and what the hive suggests to do next.
          </p>
        </div>
        <Link href="/projects/new" className="text-sm underline">New project →</Link>
      </header>

      <div className="mb-6">
        <ScopeToggle basePath="/projects" scope={scope} />
      </div>

      {projects.length === 0 && (
        <p className="text-[var(--ink-muted)]">
          {scope === 'mine'
            ? 'You have not started a project yet. Start one from a goal and we will suggest where to begin.'
            : 'No projects yet. Start one from a goal and we will suggest where to begin.'}
        </p>
      )}

      <ul className="flex flex-col gap-3">
        {[...active, ...rest].map(({ project, tasks }) => {
          const done = tasks.filter((t) => t.status === 'done').length
          return (
            <li key={project.id}>
              <Link
                href={`/projects/${project.id}`}
                className="block rounded-lg border border-[var(--border)] p-4 hover:bg-[var(--surface-muted)]"
              >
                <span className="block font-medium">{project.goal}</span>
                <span className="mt-1 block font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
                  {done}/{tasks.length} done
                  {project.target_date ? ` · by ${project.target_date}` : ''}
                  {project.status !== 'active' ? ` · ${project.status}` : ''}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </main>
  )
}
