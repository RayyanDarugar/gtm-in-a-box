import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import { getMyToolReviews, getToolDirectory } from '@/lib/retrieval/tools'
import { TOOL_CATEGORY_OPTIONS } from '@/lib/tools/categories'
import { NEW_TOOL_VALUE, type ToolReviewFormInput } from '@/lib/contribute/tool-form'
import { findMyToolReview, upsertToolReview } from '@/lib/contribute/tool-write'
import { assertConfirmed } from '@/lib/mcp/confirm'
import { json, type ToolContext } from './types'

/**
 * The GTM tool directory: what the hive uses, and what they think of it.
 *
 * Both writes are gated. A review has no draft stage — unlike a strategy, it
 * is in the shared directory the moment it lands — and the upsert replaces
 * every column including prose the founder may have written months ago. The
 * web proves they saw that prose by echoing a hidden review id back; there is
 * no form here, so the confirmation is what proves it instead.
 */

const RATING = z
  .number()
  .min(0.5)
  .max(5)
  .refine((r) => Number.isInteger(r * 2), 'Ratings go in half-star steps.')
  .describe('0.5 to 5, in half-star steps.')

const REVIEW_TEXT = {
  useCase: z.string().nullish().describe('What you used it for.'),
  goodFor: z.string().nullish().describe('Where it genuinely helps.'),
  badFor: z.string().nullish().describe('Where it falls down.'),
  tipsAndTricks: z.string().nullish().describe('What you wish you had known.'),
}

export function registerToolDirectoryTools(server: McpServer, ctx: ToolContext) {
  server.registerTool(
    'list_tools',
    {
      title: 'List GTM tools',
      description:
        'The shared tool directory: every tool the hive has used, grouped by category, ' +
        'with its average rating and the full text of every review. Use this before ' +
        'recommending a tool — what other founders actually found is more useful than ' +
        'general knowledge about the product.',
      inputSchema: z.object({}),
    },
    async () => json(await getToolDirectory(ctx.db)),
  )

  server.registerTool(
    'list_my_tool_reviews',
    {
      title: 'List my tool reviews',
      description:
        'The reviews you have already written, keyed by tool id. Call this before ' +
        'review_tool: reviewing a tool you have already reviewed REPLACES what you ' +
        'wrote, so check first and tell the user what they would be overwriting.',
      inputSchema: z.object({}),
    },
    async () => json(await getMyToolReviews(ctx.db, ctx.identity.profileId)),
  )

  server.registerTool(
    'review_tool',
    {
      title: 'Review a GTM tool',
      description:
        'Files your review of a tool, visible to every founder immediately — there is ' +
        'no draft stage. Pass toolId for something already in the directory (from ' +
        'list_tools), or newTool to add one that is not. If you already reviewed this ' +
        'tool, this REPLACES that review outright rather than adding a second one, so ' +
        'check list_my_tool_reviews first. Requires confirm: true.',
      inputSchema: z
        .object({
          toolId: z.string().uuid().nullish().describe('An id from list_tools.'),
          newTool: z
            .object({
              name: z.string().min(1),
              category: z.enum(TOOL_CATEGORY_OPTIONS),
              link: z.string().url().nullish(),
            })
            .nullish()
            .describe('Only for a tool not already in the directory.'),
          rating: RATING,
          ...REVIEW_TEXT,
          confirm: z.boolean().optional(),
        })
        // Exactly one, so "review this tool" can never quietly become "create a
        // near-duplicate of it".
        .refine(
          (v) => Boolean(v.toolId) !== Boolean(v.newTool),
          'Pass either toolId or newTool, not both and not neither.',
        ),
    },
    async (args) => {
      // Resolve what the confirmation will actually say BEFORE the gate, so the
      // human approves the real consequence rather than a generic one.
      let summary: string
      if (args.toolId) {
        const { data: tool } = await ctx.db
          .from('tools').select('name').eq('id', args.toolId).maybeSingle()
        if (!tool) throw new Error('That tool is no longer available. Pick another.')
        const existing = await findMyToolReview(ctx.db, args.toolId, ctx.identity.profileId)
        if (!existing.ok) throw new Error(existing.error)
        summary = existing.reviewId
          ? `REPLACE your existing review of ${tool.name as string} — the current text is ` +
            `discarded and cannot be recovered`
          : `publish your review of ${tool.name as string} to the shared tool directory`
      } else {
        summary =
          `add "${args.newTool!.name}" to the shared tool directory and publish your ` +
          `review of it`
      }
      assertConfirmed(args, summary)

      const value: ToolReviewFormInput = {
        tool_id: args.toolId ?? NEW_TOOL_VALUE,
        new_tool_name: args.newTool?.name ?? null,
        new_tool_link: args.newTool?.link ?? null,
        new_tool_category: args.newTool?.category ?? null,
        rating: args.rating,
        use_case: args.useCase ?? null,
        good_for: args.goodFor ?? null,
        bad_for: args.badFor ?? null,
        tips_and_tricks: args.tipsAndTricks ?? null,
      }

      // 'replace' because assertConfirmed above is the proof the caller saw
      // what it is overwriting — the same property the web's hidden review_id
      // carries, established by a different means.
      const result = await upsertToolReview(ctx.db, ctx.identity, value, { kind: 'replace' })
      if (!result.ok) throw new Error(result.error)

      ctx.revalidate.add('/tools')
      ctx.revalidate.add('/contribute/tools')
      return json({
        toolId: result.toolId,
        toolName: result.toolName,
        createdTool: result.createdTool,
        replacedExistingReview: result.replaced,
      })
    },
  )

  server.registerTool(
    'delete_my_tool_review',
    {
      title: 'Delete my tool review',
      description:
        'Retracts one of your own tool reviews. Cannot be undone. Requires confirm: true.',
      inputSchema: z.object({
        reviewId: z.string().uuid().describe('An id from list_my_tool_reviews.'),
        confirm: z.boolean().optional(),
      }),
    },
    async (args) => {
      assertConfirmed(args, 'permanently delete this review of yours from the shared directory')
      // Scoped by created_by, not id alone: the service client applies no
      // policy. `.select('id')` because a delete matching no permitted row
      // succeeds with zero rows affected.
      const { data, error } = await ctx.db
        .from('tool_reviews')
        .delete()
        .eq('id', args.reviewId)
        .eq('created_by', ctx.identity.profileId)
        .select('id')
      if (error) throw new Error('Could not delete that review. Try again.')
      if (!data || data.length === 0) throw new Error('Could not find that review.')

      ctx.revalidate.add('/tools')
      ctx.revalidate.add('/contribute/tools')
      return json({ deleted: args.reviewId })
    },
  )
}
