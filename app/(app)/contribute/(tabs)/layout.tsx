import Link from 'next/link'
import { ContributeTabs } from '@/components/ContributeTabs'

/**
 * Wraps only the three tabbed pages. `/contribute/draft/[id]` sits outside
 * this route group deliberately — it is where a founder finishes one extracted
 * draft, and giving it a tab strip would imply it is a fourth peer rather than
 * a detail view.
 */
export default function ContributeLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-2xl p-8">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-5xl font-semibold">Contribute</h1>
        <Link href="/dashboard" className="text-sm underline">
          ← Back to your library
        </Link>
      </header>
      <div className="mb-8">
        <ContributeTabs />
      </div>
      {children}
    </main>
  )
}
