/**
 * The gate on irreversible tools. Enforced here rather than by prompt
 * instructions, which models route around.
 *
 * The error message is the UX: it tells the model exactly what to do next, so
 * a well-behaved agent surfaces the summary to its human and calls again. The
 * rejection is a speed bump, not a dead end.
 *
 * `confirm` is optional in every tool's schema on purpose — the model can see
 * the field and make a first exploratory call — but only literal `true` passes.
 */
export function assertConfirmed(input: { confirm?: boolean }, summary: string): void {
  if (input.confirm !== true) {
    throw new Error(
      `Not confirmed: this would ${summary}. Show the user exactly what will happen and ` +
      `get their explicit go-ahead, then call this tool again with confirm: true.`,
    )
  }
}
