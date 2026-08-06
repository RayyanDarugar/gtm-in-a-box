import Anthropic from '@anthropic-ai/sdk'
import { EFFORT, MAX_TOKENS, MODEL } from './prompts/model'
import { briefJsonSchema, projectSuggestJsonSchema } from './prompts/schemas'
import { classifyJsonSchema } from './prompts/classify'
import { suggestionsJsonSchema } from './prompts/suggestions'
import { candidatesJsonSchema } from './ingest/schema'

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

/**
 * Chat is prose, not structured output — no `format`. Citations come back as
 * inline [[pb:<uuid>]] markers, which lib/markdown/cite.ts parses and
 * validates against the injected playbook ids at render time.
 */
export function chatRequestParams(args: {
  system: string
  messages: Anthropic.MessageParam[]
}) {
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS.chat,
    system: args.system,
    messages: args.messages,
    output_config: { effort: EFFORT.chat },
  }
}

export function classifyRequestParams(args: {
  system: string
  messages: Anthropic.MessageParam[]
}) {
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS.classify,
    system: args.system,
    messages: args.messages,
    output_config: {
      effort: EFFORT.classify,
      format: { type: 'json_schema' as const, schema: classifyJsonSchema },
    },
  }
}

export function suggestionsRequestParams(args: {
  system: string
  messages: Anthropic.MessageParam[]
}) {
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS.suggestions,
    system: args.system,
    messages: args.messages,
    output_config: {
      effort: EFFORT.suggestions,
      format: { type: 'json_schema' as const, schema: suggestionsJsonSchema },
    },
  }
}

export function projectSuggestRequestParams(args: {
  system: string
  messages: Anthropic.MessageParam[]
}) {
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS.project_suggest,
    system: args.system,
    messages: args.messages,
    output_config: {
      effort: EFFORT.project_suggest,
      format: { type: 'json_schema' as const, schema: projectSuggestJsonSchema },
    },
  }
}

export function ingestRequestParams(args: {
  system: string
  messages: Anthropic.MessageParam[]
}) {
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS.ingest,
    system: args.system,
    messages: args.messages,
    output_config: {
      effort: EFFORT.ingest,
      format: { type: 'json_schema' as const, schema: candidatesJsonSchema },
    },
  }
}
