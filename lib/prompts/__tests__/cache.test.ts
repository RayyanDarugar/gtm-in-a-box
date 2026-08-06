import { describe, expect, it } from 'vitest'
import { briefCacheDecision, suggestionsCacheUsable } from '@/lib/prompts/cache'

const V = 'v-current'
const fresh = { corpus_hash: 'c1', profile_hash: 'p1', prompt_version: V }

describe('briefCacheDecision', () => {
  it('regenerates when there is no cached row', () => {
    expect(
      briefCacheDecision({ cached: null, corpusHash: 'c1', profileHash: 'p1', promptVersion: V }),
    ).toBe('regenerate')
  })

  it('serves a row whose hashes and version all match', () => {
    expect(
      briefCacheDecision({ cached: fresh, corpusHash: 'c1', profileHash: 'p1', promptVersion: V }),
    ).toBe('serve-fresh')
  })

  it('serves stale when new playbooks landed but the prompt is unchanged', () => {
    expect(
      briefCacheDecision({ cached: fresh, corpusHash: 'c2', profileHash: 'p1', promptVersion: V }),
    ).toBe('serve-stale')
  })

  it('serves stale when the org profile changed but the prompt is unchanged', () => {
    expect(
      briefCacheDecision({ cached: fresh, corpusHash: 'c1', profileHash: 'p2', promptVersion: V }),
    ).toBe('serve-stale')
  })

  // The whole point of the version column: a voice change must not be shown
  // as "stale but here it is anyway" — the old voice is what we are hiding.
  it('regenerates on a version mismatch even when both hashes still match', () => {
    expect(
      briefCacheDecision({
        cached: { ...fresh, prompt_version: 'v-old' },
        corpusHash: 'c1',
        profileHash: 'p1',
        promptVersion: V,
      }),
    ).toBe('regenerate')
  })

  it('regenerates on a version mismatch in preference to reporting staleness', () => {
    expect(
      briefCacheDecision({
        cached: { corpus_hash: 'c9', profile_hash: 'p9', prompt_version: 'v-old' },
        corpusHash: 'c1',
        profileHash: 'p1',
        promptVersion: V,
      }),
    ).toBe('regenerate')
  })

  // Rows written before the migration backfill to ''.
  it('regenerates a pre-migration row with an empty version', () => {
    expect(
      briefCacheDecision({
        cached: { ...fresh, prompt_version: '' },
        corpusHash: 'c1',
        profileHash: 'p1',
        promptVersion: V,
      }),
    ).toBe('regenerate')
  })
})

describe('suggestionsCacheUsable', () => {
  it('is false with no cached row', () => {
    expect(
      suggestionsCacheUsable({ cached: null, profileHash: 'p1', promptVersion: V }),
    ).toBe(false)
  })

  it('is true when profile hash and version both match', () => {
    expect(
      suggestionsCacheUsable({
        cached: { profile_hash: 'p1', prompt_version: V },
        profileHash: 'p1',
        promptVersion: V,
      }),
    ).toBe(true)
  })

  it('is false when the profile changed', () => {
    expect(
      suggestionsCacheUsable({
        cached: { profile_hash: 'p2', prompt_version: V },
        profileHash: 'p1',
        promptVersion: V,
      }),
    ).toBe(false)
  })

  it('is false when the prompt version changed', () => {
    expect(
      suggestionsCacheUsable({
        cached: { profile_hash: 'p1', prompt_version: 'v-old' },
        profileHash: 'p1',
        promptVersion: V,
      }),
    ).toBe(false)
  })
})
