import { createServerClient } from '@/lib/supabase/server'
import { getMyToolReviews, getToolOptions, type MyToolReview, type ToolOption } from '@/lib/retrieval/tools'
import { ToolReviewForm } from '@/components/ToolReviewForm'

export default async function ContributeToolsPage() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()

  // A failing tool-list query must not take down the rest of the page.
  let tools: ToolOption[] = []
  try {
    tools = await getToolOptions(supabase)
  } catch {
    // The tool form still renders; its picker just offers "add a new tool" only.
  }

  let myReviews: Record<string, MyToolReview | undefined> = {}
  // Tracked separately from `myReviews` staying `{}`, because that same
  // empty shape is also the correct, successful result for a founder with no
  // reviews yet — collapsing "the query failed" into it would render a form
  // that looks fully able to pre-fill an edit but silently isn't. See the
  // notice rendered next to ToolReviewForm below.
  let myReviewsFailed = false
  if (user) {
    try {
      myReviews = await getMyToolReviews(supabase, user.id)
    } catch {
      myReviewsFailed = true
    }
  }

  return (
    <section>
      <h2 className="mb-1 font-[family-name:var(--font-space-mono)] text-sm uppercase tracking-wide text-[var(--ink-muted)]">
        Contribute a tool
      </h2>
      <p className="mb-5 text-[var(--ink-muted)]">
        Used something worth knowing about? Rate it, or add your take to a tool that&apos;s
        already in the directory.
      </p>
      <div
        className="rounded-lg border p-6"
        style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
      >
        {myReviewsFailed && (
          <p className="mb-5 text-sm text-[var(--ink-muted)]">
            Could not load your existing reviews right now, so this form can&apos;t tell which
            tools you&apos;ve already reviewed or fill in what you wrote. Refresh the page
            before editing one — reviewing a tool you&apos;ve already reviewed will otherwise be
            refused rather than risk overwriting it blank.
          </p>
        )}
        <ToolReviewForm tools={tools} myReviews={myReviews} />
      </div>
    </section>
  )
}
