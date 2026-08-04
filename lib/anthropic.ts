import Anthropic from '@anthropic-ai/sdk'
import { EFFORT, MAX_TOKENS, MODEL } from './prompts/model'
import { briefJsonSchema } from './prompts/schemas'

let client: Anthropic | null = null

export function getAnthropicClient(): Anthropic {
  if (!client) client = new Anthropic()
  return client
}

/**
 * Builds the exact params object for a brief call.
 * Deliberately omits temperature / top_p / top_k (400 on Sonnet 5) and
 * `thinking` (adaptive is the default). Always streamed by the caller.
 */
export function briefRequestParams(args: {
  system: string
  messages: Anthropic.MessageParam[]
}) {
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS.brief,
    system: args.system,
    messages: args.messages,
    output_config: {
      effort: EFFORT.brief,
      format: { type: 'json_schema' as const, schema: briefJsonSchema },
    },
  }
}
