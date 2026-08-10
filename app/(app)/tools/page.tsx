import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { getToolDirectory, type ToolCategoryGroup } from '@/lib/retrieval/tools'
import { ToolCard } from '@/components/ToolCard'

export default async function ToolsPage() {
  const supabase = await createServerClient()

  // Only to decide whose reviews get a Delete button. The button is cosmetic;
  // deleteToolReview scopes by created_by itself and the RLS policy scopes it
  // again, so a wrong id here shows a useless button rather than a usable one.
  const { data: { user } } = await supabase.auth.getUser()

  let groups: ToolCategoryGroup[]
  try {
    groups = await getToolDirectory(supabase)
  } catch {
    return (
      <main className="mx-auto max-w-4xl p-8">
        <p className="mt-8 text-[var(--ink-muted)]">Could not load the tool directory right now.</p>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-4xl p-8">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-5xl font-semibold">GTM tools</h1>
          <p className="mt-3 text-[var(--ink-muted)]">
            What the hive actually uses, reviewed by the people who ran it.
          </p>
        </div>
        <Link href="/contribute/tools" className="text-sm underline">
          Contribute a tool →
        </Link>
      </header>

      <div className="flex flex-col gap-10">
        {groups.map(({ category, tools }) => (
          <section key={category} id={category} className="scroll-mt-6">
            <h2 className="mb-4 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
              {category}
            </h2>
            {tools.length === 0 ? (
              <p className="text-sm text-[var(--ink-muted)]">
                Nothing here yet.{' '}
                <Link href="/contribute/tools" className="underline">
                  Add the first one.
                </Link>
              </p>
            ) : (
              <div className="flex flex-col gap-4">
                {tools.map((tool) => (
                  <ToolCard key={tool.id} tool={tool} viewerId={user?.id ?? null} />
                ))}
              </div>
            )}
          </section>
        ))}
      </div>
    </main>
  )
}
