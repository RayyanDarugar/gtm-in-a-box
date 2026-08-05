import { Suspense } from 'react'
import Link from 'next/link'
import { ProjectForm } from '@/components/ProjectForm'

// createProject calls suggestTasks, which runs an adaptive-thinking model
// call over the whole job catalog and can run long — same reasoning as
// app/api/brief/[jtbdId]/route.ts, whose measured cold generation is 72s.
export const maxDuration = 300

export default function NewProjectPage() {
  return (
    <main className="mx-auto max-w-2xl p-8">
      <header className="mb-8">
        <h1 className="text-5xl font-semibold">New project</h1>
        <p className="mt-3 text-[var(--ink-muted)]">
          Say what you are going after. We will suggest the jobs from the library that
          serve it, and you can add your own.
        </p>
      </header>
      <Suspense fallback={null}>
        <ProjectForm />
      </Suspense>
      <Link href="/projects" className="mt-6 inline-block text-sm underline">
        ← All projects
      </Link>
    </main>
  )
}
