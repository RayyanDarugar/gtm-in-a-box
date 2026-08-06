/**
 * Cache-freshness rules for generated briefs and suggestions.
 *
 * Two different kinds of miss, deliberately distinguished:
 *  - hash drift (new playbooks, edited org profile) → the cached answer is
 *    still real content, so it is served and flagged stale.
 *  - prompt-version drift → the cached answer is written in a voice we have
 *    replaced, so it is never shown.
 */

export type BriefCacheDecision = 'regenerate' | 'serve-fresh' | 'serve-stale'

type CachedBrief = {
  corpus_hash: string
  profile_hash: string
  prompt_version: string
}

export function briefCacheDecision(args: {
  cached: CachedBrief | null | undefined
  corpusHash: string
  profileHash: string
  promptVersion: string
}): BriefCacheDecision {
  const { cached, corpusHash, profileHash, promptVersion } = args
  if (!cached) return 'regenerate'
  // Checked before the hashes: a version mismatch outranks staleness.
  if (cached.prompt_version !== promptVersion) return 'regenerate'
  if (cached.corpus_hash !== corpusHash) return 'serve-stale'
  if (cached.profile_hash !== profileHash) return 'serve-stale'
  return 'serve-fresh'
}

export function suggestionsCacheUsable(args: {
  cached: { profile_hash: string; prompt_version: string } | null | undefined
  profileHash: string
  promptVersion: string
}): boolean {
  const { cached, profileHash, promptVersion } = args
  if (!cached) return false
  return cached.profile_hash === profileHash && cached.prompt_version === promptVersion
}
