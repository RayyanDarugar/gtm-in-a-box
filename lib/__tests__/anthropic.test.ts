import { describe, expect, it } from 'vitest'
import { briefRequestParams, chatRequestParams, classifyRequestParams } from '@/lib/anthropic'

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
