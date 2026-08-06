/** Read-only star display for a 0.5–5 rating. Renders two identical rows of
 *  glyphs stacked — a muted background row and a golden row clipped to the
 *  rating's percentage — so halves render as a partial fill rather than
 *  rounding up or down to a whole star. */
export function StarRating({ value, size = 'sm' }: { value: number; size?: 'sm' | 'md' }) {
  const pct = (Math.max(0, Math.min(5, value)) / 5) * 100
  const fontSize = size === 'md' ? '1.05rem' : '0.8rem'

  return (
    <span
      className="relative inline-block whitespace-nowrap"
      style={{ fontSize, lineHeight: 1 }}
      role="img"
      aria-label={`${value.toFixed(1)} out of 5 stars`}
    >
      <span aria-hidden="true" style={{ color: 'var(--gap)' }}>★★★★★</span>
      <span
        aria-hidden="true"
        className="absolute inset-0 overflow-hidden"
        style={{ width: `${pct}%`, color: 'var(--golden)' }}
      >
        ★★★★★
      </span>
    </span>
  )
}
