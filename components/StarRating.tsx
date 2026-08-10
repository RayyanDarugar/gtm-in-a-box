/** Read-only star display for a 0.5–5 rating. Renders two identical rows of
 *  glyphs stacked — a grey background row and a golden row clipped to the
 *  rating's percentage — so halves render as a partial fill rather than
 *  rounding up or down to a whole star.
 *
 *  The background row is `--border`, not `--gap`. `--gap` is salmon and means
 *  "content is missing here" — it marks empty categories and unfilled
 *  [NEED FROM YOU] fields. An unrated fifth star is not a gap; a 4-of-5 tool
 *  is simply rated four, and colouring the remainder salmon read as a warning
 *  about the tool. */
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
      <span aria-hidden="true" style={{ color: 'var(--border)' }}>★★★★★</span>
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
