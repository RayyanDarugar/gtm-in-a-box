export type ViewScope = 'mine' | 'company'

/** The only two valid values a `?scope=` query param can resolve to. Anything
 *  else (missing, mistyped, an old bookmarked link) falls back to the
 *  org-wide view, which is what these pages showed before this toggle existed. */
export function resolveScope(raw: string | string[] | undefined): ViewScope {
  return raw === 'mine' ? 'mine' : 'company'
}
