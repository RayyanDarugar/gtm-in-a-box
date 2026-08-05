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

/** The accent palette, cycled across GTM Library bands and job cards. */
export const BAND_ACCENTS = [
  'var(--persimmon)',
  'var(--golden)',
  'var(--mint)',
  'var(--biloba)',
  'var(--salmon)',
]

/**
 * A stable accent for a band name, so the same band always reads the same
 * color everywhere it shows up (sidebar, library grid) without maintaining
 * an explicit band-to-color map — a contributed band outside the canonical
 * eight still gets a consistent color, just from the hash rather than a
 * lookup table entry.
 */
export function bandAccent(band: string): string {
  let hash = 0
  for (let i = 0; i < band.length; i++) hash = (hash * 31 + band.charCodeAt(i)) % BAND_ACCENTS.length
  return BAND_ACCENTS[Math.abs(hash) % BAND_ACCENTS.length]
}
