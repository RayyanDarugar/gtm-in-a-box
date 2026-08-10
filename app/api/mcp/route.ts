import { createMcpHandler } from 'mcp-handler'
import { z } from 'zod'
import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { resolveIdentity } from '@/lib/mcp/identity'
import { bearerFromUrl } from '@/lib/mcp/connect'
import { createServiceClient } from '@/lib/supabase/service'
import { registerLibraryTools } from '@/lib/mcp/tools/library'
import { registerPlaybookTools } from '@/lib/mcp/tools/playbooks'
import { registerOrgContextTools } from '@/lib/mcp/tools/org-context'
import { registerToolDirectoryTools } from '@/lib/mcp/tools/tools-directory'
import { json, type ToolContext } from '@/lib/mcp/tools/types'

// The longest any single tool should need. Reads are fast; the write tools do
// a handful of round trips.
export const maxDuration = 120

async function handleMcp(request: Request): Promise<Response> {
  // Authenticate FIRST, then build a handler whose tools close over the
  // resolved identity. There is no session state between requests, and this is
  // what makes it structurally impossible for a tool to run without one.
  //
  // proxy.ts deliberately does not cover this route — MCP clients send a
  // bearer token, not a Supabase cookie — so this check is the only
  // authentication there is.
  //
  // The header is preferred and is what the CLI sends. `?token=` exists for
  // Claude Desktop's custom connector, which accepts a URL and offers nowhere
  // to put a header; see bearerFromUrl for what that costs.
  const credential = request.headers.get('authorization') ?? bearerFromUrl(request.url)
  const identity = await resolveIdentity(credential)
  if (!identity) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  // Service-role: RLS is bypassed for everything below. Tools therefore go
  // through lib/mcp/scope.ts or lib/retrieval/*, never a raw query. See the
  // spec — these tools are not RLS-protected and must not be described as if
  // they were.
  const ctx: ToolContext = { db: createServiceClient(), identity, revalidate: new Set() }

  const handler = createMcpHandler((server) => {
    server.registerTool(
      'whoami',
      {
        title: 'Who am I',
        description:
          'Returns the founder and company this token acts as. Call this first to ' +
          'verify the connection: it distinguishes an unreachable server from a bad ' +
          'token, which otherwise look identical.',
        inputSchema: z.object({}),
      },
      async () =>
        json({
          name: identity.displayName,
          email: identity.email,
          orgId: identity.orgId,
        }),
    )

    registerLibraryTools(server, ctx)
    registerPlaybookTools(server, ctx)
    registerOrgContextTools(server, ctx)
    registerToolDirectoryTools(server, ctx)
  })

  const response = await handler(request)

  // Only what a tool actually changed. An MCP publish must not leave the
  // library pages stale for web visitors — being able to do this at all is one
  // of the things the in-app route buys over a separate process.
  //
  // Swallowed on purpose, mirroring the contribute actions: by this point the
  // write has already succeeded, so a revalidation failure must not turn a
  // successful tool call into a reported error the agent would retry.
  for (const path of ctx.revalidate) {
    try {
      revalidatePath(path)
    } catch {
      // Cache staleness is recoverable; a duplicated contribution is not.
    }
  }

  return response
}

// The streamable HTTP transport uses all three verbs.
export { handleMcp as GET, handleMcp as POST, handleMcp as DELETE }
