import { CONFIDENCE_TOKENS } from '@/lib/brand'
import type { Confidence } from '@/lib/types'

export function ConfidenceBadge({ level }: { level: Confidence | null }) {
  if (!level) return null
  const token = CONFIDENCE_TOKENS[level]
  return (
    <span
      className="rounded-full px-2 py-0.5 font-[family-name:var(--font-space-mono)] text-xs"
      style={{ backgroundColor: `var(${token.varName})`, color: 'var(--ink)' }}
    >
      {token.label}
    </span>
  )
}
