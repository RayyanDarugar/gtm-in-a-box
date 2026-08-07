import Anthropic from '@anthropic-ai/sdk'
import { EFFORT, MAX_TOKENS, MODEL, type CallPath } from './prompts/model'
import { briefJsonSchema, projectSuggestJsonSchema } from './prompts/schemas'
import { classifyJsonSchema } from './prompts/classify'
import { suggestionsJsonSchema } from './prompts/suggestions'
import { candidatesJsonSchema } from './ingest/schema'

/** Where the call came from. 'mcp' is unused until the MCP server exists; the
 *  dimension is declared now because one added later cannot backfill the spend
 *  already recorded without it. */
export type Surface = 'web' | 'mcp'

export type CallTag = {
  feature: CallPath
  surface: Surface
  /** orgs.id. A uuid, deliberately — never an email, org name, playbook title
   *  or any other free text. These headers go to a third party and become
   *  dashboard facets. */
  orgId: string
  /** Set only where one user action produces more than one model call, so the
   *  calls roll up as a single run in the dashboard. */
  traceId?: string
  /** Label for this call in the run waterfall. Upstream defaults it to the
   *  model name, which is useless when every call uses the same model. */
  spanName?: string
}

/**
 * Null when the gateway is unconfigured, which is what keeps tracking strictly
 * additive — local dev, CI and the test suite never depend on it being up.
 *
 * Pure and separately exported so the branching can be tested directly: the SDK
 * keeps `defaultHeaders` on a private options object, and asserting through a
 * constructed client would depend on internals that move between minor versions.
 */
export function majordomoHeaders(tag: CallTag): Record<string, string> | null {
  const key = process.env.MAJORDOMO_API_KEY
  if (!key) return null
  return {
    'X-Majordomo-Key': key,
    // The gateway infers the provider from the request path. Stating it takes
    // that inference off the critical path for the cost of one header.
    'X-Majordomo-Provider': 'anthropic',
    'X-Majordomo-Feature': tag.feature,
    'X-Majordomo-Surface': tag.surface,
    // `||`, never `??`: Vercel sets VERCEL_ENV to the empty string in local dev
    // rather than leaving it undefined, so `??` would tag every dev call as "".
    'X-Majordomo-Environment': process.env.VERCEL_ENV || 'development',
    'X-Majordomo-Org': tag.orgId,
    ...(tag.traceId ? { 'X-Majordomo-Trace-Id': tag.traceId } : {}),
    ...(tag.spanName ? { 'X-Majordomo-Span-Name': tag.spanName } : {}),
  }
}

/**
 * A client per call, rather than a memoised singleton. The tag carries an org
 * id and sometimes a trace id, so a memo key would include them and the map
 * would grow without bound. An SDK client is a small object over `fetch` —
 * undici keeps its own connection pool — so this costs nothing next to a model
 * call that runs for seconds.
 *
 * No `import 'server-only'` here, for the reason documented in
 * lib/supabase/service.ts: this module is imported by tests running under
 * vitest's node environment, where that import throws. The runtime guard below
 * is the same protection the service-role key gets.
 *
 * `tag` is required so that a new call site cannot be added untagged — an
 * untagged call is invisible spend, and a convention would not have stopped it.
 */
export function getAnthropicClient(tag: CallTag): Anthropic {
  if (typeof window !== 'undefined') {
    throw new Error(
      'getAnthropicClient() must never run in the browser — it holds the gateway key.',
    )
  }
  const headers = majordomoHeaders(tag)
  if (!headers) return new Anthropic()
  return new Anthropic({
    baseURL: 'https://gateway.gomajordomo.com',
    defaultHeaders: headers,
  })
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
