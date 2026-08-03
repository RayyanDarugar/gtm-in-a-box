export type Confidence =
  | 'unproven'
  | 'directional'
  | 'validated_once'
  | 'repeated_successfully'

/** Weakest to strongest. Used for sorting playbooks — reverse for display. */
export const CONFIDENCE_ORDER: Confidence[] = [
  'unproven',
  'directional',
  'validated_once',
  'repeated_successfully',
]

export const CONFIDENCE_TOKENS: Record<
  Confidence,
  { label: string; varName: string }
> = {
  unproven: { label: 'Unproven', varName: '--confidence-unproven' },
  directional: { label: 'Directional', varName: '--confidence-directional' },
  validated_once: { label: 'Validated once', varName: '--confidence-validated' },
  repeated_successfully: {
    label: 'Repeated successfully',
    varName: '--confidence-repeated',
  },
}

/** Higher is stronger. Used as an ORDER BY key. */
export function confidenceRank(c: Confidence | null): number {
  if (!c) return -1
  return CONFIDENCE_ORDER.indexOf(c)
}
