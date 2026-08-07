import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import { addOrgContext, getOrgContext, removeOrgContext } from '@/lib/mcp/scope'
import { assertConfirmed } from '@/lib/mcp/confirm'
import { json, type ToolContext } from './types'

/**
 * Company context. Both writes are gated, and the reason is cost rather than
 * safety: these documents sit after the prompt-cache breakpoint, so each one
 * is re-sent uncached on every brief, chat turn and suggestions refresh for as
 * long as it exists.
 */
export function registerOrgContextTools(server: McpServer, ctx: ToolContext) {
  server.registerTool(
    'get_org_context',
    {
      title: 'Get company context',
      description:
        'Lists the documents filed as context about your company. These are injected ' +
        'into every brief, chat answer and suggestion your workspace generates. Returns ' +
        'labels and dates, not the full text.',
      inputSchema: z.object({}),
    },
    async () => json(await getOrgContext(ctx.db, ctx.identity.orgId)),
  )

  server.registerTool(
    'add_org_context',
    {
      title: 'File company context',
      description:
        'Files a document as lasting context about your company — positioning, ICP, ' +
        'how you sell. Prefer one durable document over many small ones: everything ' +
        'filed here is re-sent on every brief, chat answer and suggestion from now on, ' +
        'so this has an ongoing cost rather than a one-off one. Requires confirm: true.',
      inputSchema: z.object({
        label: z.string().min(1).describe('A short name, shown in the list.'),
        text: z.string().min(1).describe('The document text itself.'),
        confirm: z.boolean().optional(),
      }),
    },
    async (args) => {
      assertConfirmed(
        args,
        'file a document that will be re-sent, uncached, on every brief, chat answer ' +
        'and suggestion your workspace generates from now on',
      )
      const result = await addOrgContext(ctx.db, ctx.identity.orgId, {
        label: args.label,
        extractedText: args.text,
      })
      if (!result.ok) throw new Error(result.error)
      ctx.revalidate.add('/contribute/context')
      return json({ documentId: result.id })
    },
  )

  server.registerTool(
    'remove_org_context',
    {
      title: 'Remove company context',
      description:
        'Removes one filed document, so it stops being injected into future briefs, ' +
        'chat answers and suggestions. Briefs already generated from it are not ' +
        'rewritten — they go stale and offer to regenerate. Requires confirm: true.',
      inputSchema: z.object({
        documentId: z.string().uuid().describe('An id from get_org_context.'),
        confirm: z.boolean().optional(),
      }),
    },
    async (args) => {
      assertConfirmed(args, 'permanently remove this document from your company context')
      const result = await removeOrgContext(ctx.db, ctx.identity.orgId, args.documentId)
      if (!result.ok) throw new Error(result.error)
      ctx.revalidate.add('/contribute/context')
      return json({ removed: args.documentId })
    },
  )
}
