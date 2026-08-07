import { createMcpHandler } from 'mcp-handler'
import { z } from 'zod'
import { NextResponse } from 'next/server'
import { resolveIdentity } from '@/lib/mcp/identity'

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
  const identity = await resolveIdentity(request.headers.get('authorization'))
  if (!identity) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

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
      async () => ({
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              name: identity.displayName,
              email: identity.email,
              orgId: identity.orgId,
            }),
          },
        ],
      }),
    )
  })

  return handler(request)
}

// The streamable HTTP transport uses all three verbs.
export { handleMcp as GET, handleMcp as POST, handleMcp as DELETE }
