import { describe, expect, it } from 'vitest'
import type { Root } from 'mdast'
import { CITE_PROTOCOL, citeUrlTransform, remarkCitations, splitCitations } from '@/lib/markdown/cite'

const ID = '11111111-2222-3333-4444-555555555555'
const GHOST = '99999999-8888-7777-6666-555555555555'
const VALID = new Set([ID])

describe('splitCitations', () => {
  it('returns null when there is no marker, so the node is left alone', () => {
    expect(splitCitations('plain text', VALID)).toBeNull()
  })

  it('turns a valid marker into a cite: link', () => {
    const out = splitCitations(`It worked.[[pb:${ID}]]`, VALID)
    expect(out).toEqual([
      { type: 'text', value: 'It worked.' },
      {
        type: 'link',
        url: `${CITE_PROTOCOL}${ID}`,
        children: [{ type: 'text', value: 'source' }],
      },
    ])
  })

  it('drops a marker whose id was never injected', () => {
    const out = splitCitations(`Invented.[[pb:${GHOST}]]`, VALID)
    expect(out).toEqual([{ type: 'text', value: 'Invented.' }])
  })

  it('keeps text on both sides of a marker', () => {
    const out = splitCitations(`before [[pb:${ID}]] after`, VALID)
    expect(out?.map((n) => n.type)).toEqual(['text', 'link', 'text'])
  })

  it('handles two markers in one string', () => {
    const out = splitCitations(`a[[pb:${ID}]]b[[pb:${ID}]]`, VALID)
    expect(out?.filter((n) => n.type === 'link')).toHaveLength(2)
  })

  it('emits no empty text nodes when a marker is the whole string', () => {
    const out = splitCitations(`[[pb:${ID}]]`, VALID)
    expect(out).toEqual([
      { type: 'link', url: `${CITE_PROTOCOL}${ID}`, children: [{ type: 'text', value: 'source' }] },
    ])
  })
})

describe('remarkCitations', () => {
  // The reason citations are handled inside the renderer instead of by
  // splitting the string first: the model puts markers at the end of a
  // sentence, which is routinely inside a list item or a bold span.
  it('rewrites a marker nested inside bold inside a list item', () => {
    const tree: Root = {
      type: 'root',
      children: [
        {
          type: 'list',
          ordered: false,
          spread: false,
          children: [
            {
              type: 'listItem',
              spread: false,
              children: [
                {
                  type: 'paragraph',
                  children: [
                    {
                      type: 'strong',
                      children: [{ type: 'text', value: `Stack-first won.[[pb:${ID}]]` }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    }

    remarkCitations([ID])()(tree)

    const strong = (tree.children[0] as any).children[0].children[0].children[0]
    expect(strong.children).toHaveLength(2)
    expect(strong.children[1]).toEqual({
      type: 'link',
      url: `${CITE_PROTOCOL}${ID}`,
      children: [{ type: 'text', value: 'source' }],
    })
  })

  it('leaves a tree with no markers structurally unchanged', () => {
    const tree: Root = {
      type: 'root',
      children: [{ type: 'paragraph', children: [{ type: 'text', value: 'nothing here' }] }],
    }
    const before = JSON.stringify(tree)
    remarkCitations([ID])()(tree)
    expect(JSON.stringify(tree)).toBe(before)
  })
})

describe('citeUrlTransform', () => {
  // react-markdown's default urlTransform strips unknown protocols, which
  // would silently blank every citation href.
  it('passes cite: URLs through untouched', () => {
    expect(citeUrlTransform(`${CITE_PROTOCOL}${ID}`)).toBe(`${CITE_PROTOCOL}${ID}`)
  })

  it('still allows ordinary https links', () => {
    expect(citeUrlTransform('https://example.com/a')).toBe('https://example.com/a')
  })

  it('still strips javascript: URLs', () => {
    expect(citeUrlTransform('javascript:alert(1)')).toBe('')
  })
})
