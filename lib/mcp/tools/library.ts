import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import { getJtbdList, getPlaybooksForJtbd } from '@/lib/retrieval/jtbd'
import { getPlaybookSearchIndex, searchLibrary } from '@/lib/retrieval/search'
import { getMyDrafts } from '@/lib/mcp/scope'
import { json, type ToolContext } from './types'

/**
 * Read tools over the shared library. All Tier 1.
 *
 * These reuse the same retrieval functions the web pages call, unchanged.
 * That matters more than it looks: both already filter to
 * `status = 'published'`, which is what keeps every founder's unfinished
 * drafts out of shared reads even though the service client applies no RLS.
 */
export function registerLibraryTools(server: McpServer, ctx: ToolContext) {
  server.registerTool(
    'list_jtbds',
    {
      title: 'List categories',
      description:
        'Lists the published categories (jobs to be done) a strategy can be filed under. ' +
        'Call this before creating a strategy: jtbd_id must be one of these ids, and a ' +
        'category that is merely proposed is not a valid home. If nothing here fits, say ' +
        'so rather than forcing it — new categories are proposed by a person in the app.',
      inputSchema: z.object({}),
    },
    async () => json(await getJtbdList(ctx.db)),
  )

  server.registerTool(
    'search_strategies',
    {
      title: 'Search strategies',
      description:
        'Full-text search across published strategies in the shared library, grouped by ' +
        'category. Returns summaries — call get_strategies for the full detail of a ' +
        "category's plays. Drafts are never returned, including your own; use " +
        'list_my_drafts for those.',
      inputSchema: z.object({
        query: z.string().min(2).describe('What you are looking for, in plain words.'),
      }),
    },
    async ({ query }) => {
      // searchLibrary needs the catalog as well as the index: results are
      // grouped by category, so it resolves ids to titles.
      const [jtbds, index] = await Promise.all([
        getJtbdList(ctx.db),
        getPlaybookSearchIndex(ctx.db),
      ])
      return json(searchLibrary(jtbds, index, query))
    },
  )

  server.registerTool(
    'get_strategies',
    {
      title: 'Get strategies in a category',
      description:
        'Returns the full published strategies filed under one category, with their ' +
        'motions and assets. Use this to read how something was actually run before ' +
        'writing your own version of it.',
      inputSchema: z.object({
        jtbdId: z.string().uuid().describe('A category id from list_jtbds.'),
      }),
    },
    async ({ jtbdId }) => json(await getPlaybooksForJtbd(ctx.db, jtbdId)),
  )

  server.registerTool(
    'list_my_drafts',
    {
      title: 'List my drafts',
      description:
        'Your unfinished strategies. Drafts are visible only to you until published, and ' +
        'a draft still carrying a [NEED FROM YOU] marker cannot be published.',
      inputSchema: z.object({}),
    },
    async () => json(await getMyDrafts(ctx.db, ctx.identity.profileId)),
  )
}
