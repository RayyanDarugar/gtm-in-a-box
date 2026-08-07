import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  briefRequestParams,
  chatRequestParams,
  classifyRequestParams,
  getAnthropicClient,
  majordomoHeaders,
} from '@/lib/anthropic'

const args = {
  system: 'SYSTEM',
  messages: [
    {
      role: 'user' as const,
      content: [
        { type: 'text' as const, text: 'CORPUS', cache_control: { type: 'ephemeral' as const } },
        { type: 'text' as const, text: 'ORG' },
      ],
    },
  ],
}

describe('briefRequestParams', () => {
  const params = briefRequestParams(args) as Record<string, unknown>

  it('uses the pinned model', () => {
    expect(params.model).toBe('claude-sonnet-5')
  })

  it('never sends sampling parameters — Sonnet 5 rejects them', () => {
    expect(params.temperature).toBeUndefined()
    expect(params.top_p).toBeUndefined()
    expect(params.top_k).toBeUndefined()
  })

  it('never sends a thinking parameter — adaptive is the default', () => {
    expect(params.thinking).toBeUndefined()
  })

  it('requests high effort and the structured brief format', () => {
    const oc = params.output_config as Record<string, unknown>
    expect(oc.effort).toBe('high')
    expect((oc.format as Record<string, unknown>).type).toBe('json_schema')
  })

  it('allocates enough max_tokens for thinking plus output', () => {
    expect(params.max_tokens).toBeGreaterThanOrEqual(8000)
  })

  it('passes the message blocks through untouched so caching is preserved', () => {
    expect(params.messages).toBe(args.messages)
  })
})

const chatArgs = {
  system: 'SYSTEM',
  messages: [
    {
      role: 'user' as const,
      content: [
        { type: 'text' as const, text: 'CORPUS', cache_control: { type: 'ephemeral' as const } },
        { type: 'text' as const, text: 'QUESTION' },
      ],
    },
  ],
}

describe('chatRequestParams', () => {
  const p = chatRequestParams(chatArgs) as Record<string, unknown>

  it('uses the pinned model', () => {
    expect(p.model).toBe('claude-sonnet-5')
  })

  it('never sends sampling parameters', () => {
    expect(p.temperature).toBeUndefined()
    expect(p.top_p).toBeUndefined()
    expect(p.top_k).toBeUndefined()
  })

  it('never sends a thinking parameter', () => {
    expect(p.thinking).toBeUndefined()
  })

  it('requests high effort and does NOT force a json format — chat is prose', () => {
    const oc = p.output_config as Record<string, unknown>
    expect(oc.effort).toBe('high')
    expect(oc.format).toBeUndefined()
  })

  it('passes the message blocks through untouched so caching is preserved', () => {
    expect(p.messages).toBe(chatArgs.messages)
  })
})

describe('classifyRequestParams', () => {
  const p = classifyRequestParams(chatArgs) as Record<string, unknown>

  it('forces the classification json schema', () => {
    const oc = p.output_config as Record<string, unknown>
    expect((oc.format as Record<string, unknown>).type).toBe('json_schema')
  })

  it('uses a small token budget — classification is a short answer', () => {
    expect(p.max_tokens).toBeLessThanOrEqual(2000)
  })
})

const tag = {
  feature: 'brief' as const,
  surface: 'web' as const,
  orgId: '11111111-2222-3333-4444-555555555555',
}

describe('majordomoHeaders', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('returns null when the gateway is not configured', () => {
    vi.stubEnv('MAJORDOMO_API_KEY', undefined)
    expect(majordomoHeaders(tag)).toBeNull()
  })

  it('carries the key, provider and every dimension when configured', () => {
    vi.stubEnv('MAJORDOMO_API_KEY', 'mdm_sk_test')
    vi.stubEnv('VERCEL_ENV', 'production')
    expect(majordomoHeaders(tag)).toEqual({
      'X-Majordomo-Key': 'mdm_sk_test',
      'X-Majordomo-Provider': 'anthropic',
      'X-Majordomo-Feature': 'brief',
      'X-Majordomo-Surface': 'web',
      'X-Majordomo-Environment': 'production',
      'X-Majordomo-Org': '11111111-2222-3333-4444-555555555555',
    })
  })

  it('falls back to development when VERCEL_ENV is unset', () => {
    vi.stubEnv('MAJORDOMO_API_KEY', 'mdm_sk_test')
    vi.stubEnv('VERCEL_ENV', undefined)
    expect(majordomoHeaders(tag)?.['X-Majordomo-Environment']).toBe('development')
  })

  // Vercel sets VERCEL_ENV to '' in local dev rather than leaving it undefined.
  // `??` would pass the empty string through and tag every dev call as "".
  it('falls back to development when VERCEL_ENV is the empty string', () => {
    vi.stubEnv('MAJORDOMO_API_KEY', 'mdm_sk_test')
    vi.stubEnv('VERCEL_ENV', '')
    expect(majordomoHeaders(tag)?.['X-Majordomo-Environment']).toBe('development')
  })

  it('omits the run headers entirely when no trace is given', () => {
    vi.stubEnv('MAJORDOMO_API_KEY', 'mdm_sk_test')
    const headers = majordomoHeaders(tag)!
    expect('X-Majordomo-Trace-Id' in headers).toBe(false)
    expect('X-Majordomo-Span-Name' in headers).toBe(false)
  })

  it('carries the run headers when a trace is given', () => {
    vi.stubEnv('MAJORDOMO_API_KEY', 'mdm_sk_test')
    const headers = majordomoHeaders({ ...tag, traceId: 'trace-1', spanName: 'classify' })!
    expect(headers['X-Majordomo-Trace-Id']).toBe('trace-1')
    expect(headers['X-Majordomo-Span-Name']).toBe('classify')
  })

  it('tags the feature it is given, not a fixed one', () => {
    vi.stubEnv('MAJORDOMO_API_KEY', 'mdm_sk_test')
    expect(majordomoHeaders({ ...tag, feature: 'ingest' })?.['X-Majordomo-Feature'])
      .toBe('ingest')
  })
})

describe('getAnthropicClient', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('talks to the Anthropic API directly when the gateway is unconfigured', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test')
    vi.stubEnv('MAJORDOMO_API_KEY', undefined)
    expect(getAnthropicClient(tag).baseURL).toBe('https://api.anthropic.com')
  })

  it('routes through the gateway when configured', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test')
    vi.stubEnv('MAJORDOMO_API_KEY', 'mdm_sk_test')
    expect(getAnthropicClient(tag).baseURL).toBe('https://gateway.gomajordomo.com')
  })

  // The Anthropic SDK appends /v1/messages itself. Majordomo's own examples show
  // /v1 because the OpenAI SDK wants it in the base URL; copying that verbatim
  // would produce /v1/v1/messages.
  it('does not put a /v1 suffix on the gateway base URL', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test')
    vi.stubEnv('MAJORDOMO_API_KEY', 'mdm_sk_test')
    expect(getAnthropicClient(tag).baseURL).not.toContain('/v1')
  })
})
