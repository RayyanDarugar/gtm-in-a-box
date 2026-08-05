import { describe, expect, it } from 'vitest'
import { checkedValues, defaultValueOf, submittedValues } from '@/lib/form-values'

function fd(pairs: [string, string][]): FormData {
  const f = new FormData()
  for (const [k, v] of pairs) f.append(k, v)
  return f
}

describe('submittedValues', () => {
  it('keeps single values as strings', () => {
    expect(submittedValues(fd([['title', 'Cold outbound']]))).toEqual({ title: 'Cold outbound' })
  })

  it('collects repeated keys into an array, in order', () => {
    const v = submittedValues(fd([['motions', 'a'], ['motions', 'b'], ['motions', 'c']]))
    expect(v.motions).toEqual(['a', 'b', 'c'])
  })

  it('never echoes a password, even when not named in omit', () => {
    const v = submittedValues(fd([['email', 'a@b.co'], ['password', 'hunter2']]))
    expect(v).toEqual({ email: 'a@b.co' })
    expect(JSON.stringify(v)).not.toContain('hunter2')
  })

  it('drops React internal action-id fields', () => {
    const v = submittedValues(fd([['$ACTION_ID_abc', 'x'], ['title', 'keep']]))
    expect(v).toEqual({ title: 'keep' })
  })

  it('honours additional omitted keys', () => {
    const v = submittedValues(fd([['token', 'secret'], ['title', 'keep']]), ['token'])
    expect(v).toEqual({ title: 'keep' })
  })

  it('preserves empty strings so a cleared field stays cleared', () => {
    expect(submittedValues(fd([['icp', '']]))).toEqual({ icp: '' })
  })
})

describe('defaultValueOf', () => {
  it('returns the string value', () => {
    expect(defaultValueOf({ a: 'x' }, 'a')).toBe('x')
  })

  it('returns empty string for a missing key, undefined values, or an array', () => {
    expect(defaultValueOf({ a: 'x' }, 'b')).toBe('')
    expect(defaultValueOf(undefined, 'a')).toBe('')
    expect(defaultValueOf({ a: ['x', 'y'] }, 'a')).toBe('')
  })
})

describe('checkedValues', () => {
  it('handles none, one, and many', () => {
    expect(checkedValues(undefined, 'm').size).toBe(0)
    expect(checkedValues({}, 'm').size).toBe(0)
    expect([...checkedValues({ m: 'a' }, 'm')]).toEqual(['a'])
    expect([...checkedValues({ m: ['a', 'b'] }, 'm')]).toEqual(['a', 'b'])
  })
})
