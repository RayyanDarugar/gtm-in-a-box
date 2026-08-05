/** One rendered turn. Shared by the live chat pane and by replayed history,
 *  so it lives here rather than in either consumer. */
export type Turn = {
  role: 'user' | 'assistant'
  content: string
  /** Playbook ids that were actually injected for this answer. Anything cited
   *  outside this list is dropped rather than linked. */
  validIds: string[]
  /** playbook id → its category's slug, for building citation links. */
  slugById: Record<string, string>
}
