/**
 * The single source of truth for model selection.
 * Sonnet 5 notes:
 *  - adaptive thinking is on by default; do NOT pass a `thinking` param
 *  - temperature / top_p / top_k are rejected with a 400; never pass them
 *  - always stream; max_tokens caps thinking + response text together
 */
export const MODEL = 'claude-sonnet-5' as const

/**
 * Bump whenever any system prompt's wording or any structured-output schema
 * changes. Cached briefs and suggestions carrying a different value are
 * regenerated rather than served — a voice change must not surface as stale
 * content the reader is merely nudged to refresh.
 */
export const PROMPT_VERSION = '2026-08-10-strategies'

export type CallPath =
  | 'brief'
  | 'chat'
  | 'suggestions'
  | 'classify'
  | 'handoff'
  | 'project_suggest'
  | 'ingest'

/** Effort per call path. Phase 4 sweeps these; keep them uniform until then. */
export const EFFORT: Record<CallPath, 'low' | 'medium' | 'high' | 'xhigh' | 'max'> = {
  brief: 'high',
  chat: 'high',
  suggestions: 'high',
  classify: 'high',
  handoff: 'high',
  project_suggest: 'high',
  // Stays 'high' with every other path. Ingest is the strongest candidate for
  // raising first — it distils a rambling transcript into several playbooks in
  // one call, and thin output here is what a founder fixes by hand afterwards —
  // but the effort sweep is deliberately deferred until Majordomo can measure
  // it, and schemas.test.ts pins the uniformity. Raise it there, against real
  // transcripts, not here by feel.
  ingest: 'high',
}

export const MAX_TOKENS: Record<CallPath, number> = {
  brief: 8000,
  chat: 8000,
  suggestions: 4000,
  classify: 2000,
  handoff: 12000,
  project_suggest: 4000,
  ingest: 16000,
}
