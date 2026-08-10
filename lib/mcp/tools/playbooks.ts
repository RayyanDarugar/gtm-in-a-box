import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import { playbookFormSchema, type PlaybookFormInput } from '@/lib/contribute/playbook-form'
import {
  computePlaybookStatus,
  createPlaybook,
  publishDraft,
  updatePlaybook,
} from '@/lib/contribute/write'
import { assertConfirmed } from '@/lib/mcp/confirm'
import { json, type ToolContext } from './types'

/**
 * Derived from the form's own schema rather than restated, so a tool can never
 * write a row the manual editor could not have. Only the three fields the form
 * itself requires stay required; the rest are optional here because a model
 * supplying `null` for twelve keys is noise.
 */
const PLAYBOOK_FIELDS = playbookFormSchema.partial().required({
  jtbd_id: true,
  one_sentence: true,
  what_we_tried: true,
})

/** Fills the keys the form expects but a tool call may have omitted. */
function toFormInput(args: z.infer<typeof PLAYBOOK_FIELDS>): PlaybookFormInput {
  return {
    jtbd_id: args.jtbd_id,
    one_sentence: args.one_sentence,
    what_we_tried: args.what_we_tried,
    use_when: args.use_when ?? null,
    do_not_use_when: args.do_not_use_when ?? null,
    desired_outcome: args.desired_outcome ?? null,
    progress_signals: args.progress_signals ?? null,
    inputs_required: args.inputs_required ?? null,
    outputs_produced: args.outputs_produced ?? null,
    what_worked: args.what_worked ?? null,
    what_did_not_work: args.what_did_not_work ?? null,
    evidence: args.evidence ?? null,
    confidence: args.confidence ?? null,
    customization: args.customization ?? null,
    open_questions: args.open_questions ?? null,
    assets_raw: args.assets_raw ?? null,
    motions: args.motions ?? [],
  }
}

const EDITORIAL =
  'Write it the way a founder would tell another founder what they actually did: ' +
  'concrete, first-person about the work rather than about the conversation, and ' +
  'specific about what worked and what did not. what_we_tried is the most useful ' +
  'field in the form. Leave a field null rather than filling it with something thin.'

export function registerPlaybookTools(server: McpServer, ctx: ToolContext) {
  server.registerTool(
    'create_draft_strategy',
    {
      title: 'Create a draft strategy',
      description:
        'Files a new strategy as a DRAFT, visible only to you until you publish it. ' +
        'Nothing you create here reaches the shared library on its own. ' +
        `Call list_jtbds first for a valid jtbd_id. ${EDITORIAL}`,
      inputSchema: PLAYBOOK_FIELDS,
    },
    async (args) => {
      const result = await createPlaybook(
        ctx.db,
        ctx.identity,
        toFormInput(args),
        // Unconditional, exactly as candidateToRow does for ingestion: an
        // MCP-created row is never born published.
        'needs_review',
      )
      if (!result.ok) throw new Error(result.error)
      ctx.revalidate.add('/contribute')
      return json({ draftId: result.playbookId, status: 'needs_review' })
    },
  )

  server.registerTool(
    'update_draft_strategy',
    {
      title: 'Update a draft strategy',
      description:
        'Revises one of your drafts. The draft stays a draft: this tool cannot publish, ' +
        'however complete the content becomes. Use publish_strategy for that. ' +
        `Send the whole strategy, not just changed fields — omitted fields are cleared. ${EDITORIAL}`,
      inputSchema: PLAYBOOK_FIELDS.extend({
        strategyId: z.string().uuid().describe('A draft id from list_my_drafts.'),
      }),
    },
    async (args) => {
      // computePlaybookStatus is called for its confidence normalization only;
      // its status is deliberately DISCARDED. This tool is ungated, so a status
      // derived from cleared markers would let an agent publish into the shared
      // library without ever touching the gated tool, making the confirm gate
      // decorative.
      const { normalized } = computePlaybookStatus(toFormInput(args))
      const result = await updatePlaybook(
        ctx.db,
        ctx.identity,
        args.strategyId,
        normalized,
        'needs_review',
      )
      if (!result.ok) throw new Error(result.error)
      ctx.revalidate.add('/contribute')
      return json({ draftId: result.playbookId, status: 'needs_review' })
    },
  )

  server.registerTool(
    'publish_strategy',
    {
      title: 'Publish a draft',
      description:
        'Publishes one of your drafts into the shared library, where every founder in ' +
        'the community reads it and it can be injected into their briefs. Refuses while ' +
        'any [NEED FROM YOU] marker remains. Requires confirm: true.',
      inputSchema: z.object({
        strategyId: z.string().uuid().describe('A draft id from list_my_drafts.'),
        confirm: z.boolean().optional(),
      }),
    },
    async (args) => {
      assertConfirmed(
        args,
        'publish this draft into the shared library, where every founder reads it',
      )
      const result = await publishDraft(ctx.db, ctx.identity, args.strategyId)
      if (!result.ok) throw new Error(result.error)
      // Now visible to everyone, so the library pages must not stay stale.
      ctx.revalidate.add('/dashboard')
      ctx.revalidate.add('/hive')
      ctx.revalidate.add('/contribute')
      return json({ published: result.playbookId })
    },
  )

  server.registerTool(
    'discard_draft',
    {
      title: 'Discard a draft',
      description:
        'Deletes one of your drafts and everything attached to it. Cannot be undone. ' +
        'Requires confirm: true.',
      inputSchema: z.object({
        strategyId: z.string().uuid().describe('A draft id from list_my_drafts.'),
        confirm: z.boolean().optional(),
      }),
    },
    async (args) => {
      assertConfirmed(args, 'discard this draft permanently')
      // Scoped by created_by and status, not id alone: the service client
      // applies no policy, and this must never reach a published playbook.
      const { data, error } = await ctx.db
        .from('playbooks')
        .delete()
        .eq('id', args.strategyId)
        .eq('created_by', ctx.identity.profileId)
        .eq('status', 'needs_review')
        .select('id')
      if (error) throw new Error('Could not discard that draft. Try again.')
      // Zero rows is a success with nothing affected, not an error.
      if (!data || data.length === 0) throw new Error('Could not find that draft.')
      ctx.revalidate.add('/contribute')
      return json({ discarded: args.strategyId })
    },
  )
}
