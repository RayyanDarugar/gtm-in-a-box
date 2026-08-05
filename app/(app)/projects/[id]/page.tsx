import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { getProjectWithTasks, type ProjectDetail } from '@/lib/retrieval/projects'
import { ProjectBoard } from '@/components/ProjectBoard'

// completeTask and resuggest, hosted by this page, both call suggestTasks —
// an adaptive-thinking model call over the whole job catalog that can run
// long — same reasoning as app/api/brief/[jtbdId]/route.ts.
export const maxDuration = 300

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createServerClient()

  let data: ProjectDetail | null
  try {
    data = await getProjectWithTasks(supabase, id)
  } catch {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <p className="text-[var(--ink-muted)]">Could not load this project right now.</p>
      </main>
    )
  }
  if (!data) notFound()

  const { project, tasks } = data

  return (
    <main className="mx-auto max-w-3xl p-8">
      <header className="mb-8">
        <h1 className="line-clamp-3 text-2xl font-semibold" title={project.goal}>
          {project.goal}
        </h1>
        {project.target_date && (
          <p className="mt-2 font-[family-name:var(--font-space-mono)] text-sm text-[var(--ink-muted)]">
            by {project.target_date}
          </p>
        )}
      </header>

      <ProjectBoard projectId={project.id} tasks={tasks} />

      <Link href="/projects" className="mt-8 inline-block text-sm underline">
        ← All projects
      </Link>
    </main>
  )
}
