import { describe, expect, it } from 'vitest'
import {
  extractAssets,
  hasPlaceholder,
  normalizeConfidence,
  normalizeName,
  rowHash,
  slugify,
  splitMotions,
} from '@/lib/import/normalize'

describe('normalizeConfidence', () => {
  it('folds casing variants to one enum value', () => {
    expect(normalizeConfidence('Validated Once').value).toBe('validated_once')
    expect(normalizeConfidence('Validated once').value).toBe('validated_once')
    expect(normalizeConfidence('  validated once  ').value).toBe('validated_once')
  })

  it('handles the remaining levels', () => {
    expect(normalizeConfidence('Unproven').value).toBe('unproven')
    expect(normalizeConfidence('Directional').value).toBe('directional')
    expect(normalizeConfidence('Repeated successfully').value).toBe(
      'repeated_successfully',
    )
  })

  it('flags placeholder text for review instead of guessing', () => {
    const result = normalizeConfidence(
      '[NEED FROM RAYYAN] Marked Unproven pending evidence that it changed a decision.',
    )
    expect(result.needsReview).toBe(true)
    expect(result.value).toBeNull()
  })

  it('returns null for empty input without flagging review', () => {
    expect(normalizeConfidence(null)).toEqual({ value: null, needsReview: false })
    expect(normalizeConfidence('')).toEqual({ value: null, needsReview: false })
  })
})

describe('splitMotions', () => {
  it('splits a comma-separated multi-value cell', () => {
    expect(
      splitMotions('Outbound-Sales-led, Founder-Sales-Led, PLG Self-Serve'),
    ).toEqual(['outbound-sales-led', 'founder-sales-led', 'plg-self-serve'])
  })

  it('maps a single value with trailing whitespace', () => {
    expect(splitMotions('Event/Field marketing ')).toEqual(['event-field-marketing'])
  })

  it('maps unrecognized freetext to other', () => {
    expect(splitMotions('Other: B2C paid + organic (blended)')).toEqual(['other'])
  })

  it('deduplicates repeated values', () => {
    expect(splitMotions('Foundational, Foundational')).toEqual(['foundational'])
  })

  it('returns an empty array for empty input', () => {
    expect(splitMotions(null)).toEqual([])
    expect(splitMotions('   ')).toEqual([])
  })
})

describe('normalizeName', () => {
  it('trims and collapses whitespace', () => {
    expect(normalizeName('Manav Johar ')).toBe('manav johar')
    expect(normalizeName('Manav  Johar')).toBe('manav johar')
  })

  it('returns an empty string for empty input', () => {
    expect(normalizeName(null)).toBe('')
  })
})

describe('extractAssets', () => {
  it('extracts a bare domain that was never hotlinked', () => {
    const assets = extractAssets('kana-demo-five.vercel.app, Github repo with my skills')
    expect(assets[0].url).toBe('https://kana-demo-five.vercel.app')
    expect(assets.some((a) => a.label.includes('Github repo'))).toBe(true)
  })

  it('extracts a full URL and classifies it', () => {
    const assets = extractAssets('https://app.gohawser.ai/signin')
    expect(assets).toHaveLength(1)
    expect(assets[0].url).toBe('https://app.gohawser.ai/signin')
    expect(assets[0].kind).toBe('tool')
  })

  it('classifies a github URL as a repo', () => {
    expect(extractAssets('https://github.com/acme/skills')[0].kind).toBe('repo')
  })

  it('keeps non-URL prose as a label-only asset', () => {
    const assets = extractAssets('The notion template is to be submitted')
    expect(assets).toHaveLength(1)
    expect(assets[0].url).toBeNull()
    expect(assets[0].label).toBe('The notion template is to be submitted')
  })

  it('returns nothing for empty input', () => {
    expect(extractAssets(null)).toEqual([])
    expect(extractAssets('n/a')).toEqual([])
  })

  it('recognizes a bare notion.so short link with no scheme', () => {
    const assets = extractAssets('notion.so/acme/GTM-Playbook-abc123')
    expect(assets).toHaveLength(1)
    expect(assets[0].url).toBe('https://notion.so/acme/GTM-Playbook-abc123')
  })
})

describe('slugify', () => {
  it('produces a stable url-safe slug', () => {
    expect(slugify('Outbound: list building and account research')).toBe(
      'outbound-list-building-and-account-research',
    )
    expect(slugify('Initial GTM strategy & market context')).toBe(
      'initial-gtm-strategy-market-context',
    )
  })
})

describe('hasPlaceholder', () => {
  it('detects the NEED FROM marker anywhere in the row', () => {
    expect(hasPlaceholder(['fine', '[NEED FROM RAYYAN] fix this', null])).toBe(true)
  })

  it('detects a bare [NEED] marker with no description', () => {
    expect(hasPlaceholder(['fine', '[NEED]', null])).toBe(true)
  })

  it('detects a [NEED] marker followed by a description, as used in the live sheet', () => {
    expect(
      hasPlaceholder([
        'fine',
        '[NEED] Call recordings interview brief docs question sets',
        null,
      ]),
    ).toBe(true)
  })

  it('returns false for a clean row', () => {
    expect(hasPlaceholder(['fine', 'also fine', null])).toBe(false)
  })

  it('does not flag unrelated prose that happens to contain the word "need"', () => {
    expect(
      hasPlaceholder(['fine', 'We need to follow up with the customer next week.', null]),
    ).toBe(false)
  })
})

describe('rowHash', () => {
  it('is stable across calls', () => {
    expect(rowHash(['a', 'b', null])).toBe(rowHash(['a', 'b', null]))
  })

  it('changes when any value changes', () => {
    expect(rowHash(['a', 'b', null])).not.toBe(rowHash(['a', 'c', null]))
  })

  it('treats null and empty string identically', () => {
    expect(rowHash(['a', null])).toBe(rowHash(['a', '']))
  })
})
