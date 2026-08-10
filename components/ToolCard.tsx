'use client'

import { useActionState, useState } from 'react'
import { StarRating } from './StarRating'
import { deleteToolReview, type ActionState } from '@/app/(app)/contribute/actions'
import type { ToolWithReviews } from '@/lib/types'

function ReviewField({ label, value }: { label: string; value: string | null }) {
  if (!value) return null
  return (
    <div className="mt-2">
      <div className="font-[family-name:var(--font-space-mono)] text-xs uppercase text-[var(--ink-muted)]">
        {label}
      </div>
      <p className="mt-0.5 whitespace-pre-wrap text-sm">{value}</p>
    </div>
  )
}

/** Matching DraftList's DiscardButton: one click, no confirmation step. */
function DeleteReviewButton({ reviewId }: { reviewId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(deleteToolReview, {})

  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="review_id" value={reviewId} />
      {state.error && (
        <span role="alert" className="text-xs text-[var(--persimmon)]">
          {state.error}
        </span>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded border px-2 py-1 text-xs hover:bg-[var(--surface-muted)] disabled:opacity-60"
        style={{ borderColor: 'var(--border)' }}
      >
        {pending ? 'Deleting…' : 'Delete'}
      </button>
    </form>
  )
}

export function ToolCard({
  tool,
  viewerId,
}: {
  tool: ToolWithReviews
  /** Null when signed out. Used only to decide whether to offer a delete —
   *  deleteToolReview and the RLS policy both scope by created_by regardless. */
  viewerId?: string | null
}) {
  const [open, setOpen] = useState(false)

  return (
    <article
      className="rounded-lg border p-5"
      style={{ borderColor: 'var(--border)', background: 'var(--surface)', borderLeft: '3px solid var(--mint)' }}
    >
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-start justify-between gap-3 text-left"
      >
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-lg font-semibold">{tool.name}</h4>
            {tool.link && (
              <a
                href={tool.link}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="text-sm underline"
                style={{ color: 'var(--ink-muted)' }}
              >
                Visit ↗
              </a>
            )}
          </div>
          <div className="mt-1 flex items-center gap-2">
            {tool.avgRating !== null ? (
              <>
                <StarRating value={tool.avgRating} />
                <span className="font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
                  {tool.avgRating.toFixed(1)} · {tool.reviewCount} review{tool.reviewCount === 1 ? '' : 's'}
                </span>
              </>
            ) : (
              <span className="font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
                No reviews yet
              </span>
            )}
          </div>
        </div>
      </button>

      {open && (
        <div className="mt-4 flex flex-col gap-4 border-t border-[var(--border)] pt-3">
          {tool.reviews.length === 0 ? (
            <p className="text-sm text-[var(--ink-muted)]">
              Nobody in the hive has reviewed this yet. Be the first from the contribute page.
            </p>
          ) : (
            tool.reviews.map((review) => (
              <div key={review.id} className="rounded border p-3" style={{ borderColor: 'var(--border)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <StarRating value={review.rating} />
                    <span className="font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
                      {review.rating.toFixed(1)}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-sm">
                      <span className="font-medium">{review.contributor?.name ?? 'Unknown'}</span>
                      {review.contributor?.email && (
                        <>
                          {' · '}
                          <a href={`mailto:${review.contributor.email}`} className="underline">
                            {review.contributor.email}
                          </a>
                        </>
                      )}
                    </div>
                    {/* Both sides checked for null: created_by goes null when a
                        reviewer's profile is deleted, and a signed-out viewer
                        is null too — `null === null` would offer every
                        de-authored review to everyone. */}
                    {viewerId != null && review.created_by === viewerId && (
                      <DeleteReviewButton reviewId={review.id} />
                    )}
                  </div>
                </div>
                <ReviewField label="Use case" value={review.use_case} />
                <ReviewField label="Good for" value={review.good_for} />
                <ReviewField label="Bad for" value={review.bad_for} />
                <ReviewField label="Tips and tricks" value={review.tips_and_tricks} />
              </div>
            ))
          )}
        </div>
      )}
    </article>
  )
}
