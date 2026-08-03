import { describe, expect, it } from 'vitest'

describe('toolchain', () => {
  it('runs vitest with TypeScript', () => {
    const value: string = 'gtm-in-a-box'
    expect(value).toBe('gtm-in-a-box')
  })
})
