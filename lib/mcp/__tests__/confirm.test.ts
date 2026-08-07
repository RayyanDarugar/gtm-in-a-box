import { describe, expect, it } from 'vitest'
import { assertConfirmed } from '@/lib/mcp/confirm'

describe('assertConfirmed', () => {
  it('passes on literal true', () => {
    expect(() => assertConfirmed({ confirm: true }, 'do the thing')).not.toThrow()
  })

  it('throws when the field is absent', () => {
    expect(() => assertConfirmed({}, 'do the thing')).toThrow(/Not confirmed/)
  })

  it('throws on false', () => {
    expect(() => assertConfirmed({ confirm: false }, 'do the thing')).toThrow(/Not confirmed/)
  })

  // The field is optional so the model can make a first exploratory call, but
  // anything other than literal true must be rejected — a truthy string is the
  // shape a model most plausibly sends by mistake.
  it('rejects truthy non-true values', () => {
    expect(() => assertConfirmed({ confirm: 'yes' as never }, 'x')).toThrow(/Not confirmed/)
    expect(() => assertConfirmed({ confirm: 1 as never }, 'x')).toThrow(/Not confirmed/)
  })

  it('puts the summary in the message so the agent can relay it verbatim', () => {
    expect(() => assertConfirmed({}, 'publish "How we hire" to the shared library'))
      .toThrow(/publish "How we hire" to the shared library/)
  })

  it('tells the model how to retry', () => {
    expect(() => assertConfirmed({}, 'x')).toThrow(/confirm: true/)
  })
})
