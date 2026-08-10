import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

const PUBLIC_PATHS = ['/sign-in', '/sign-up']

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (items) => {
          for (const { name, value } of items) request.cookies.set(name, value)
          response = NextResponse.next({ request })
          for (const { name, value, options } of items) {
            response.cookies.set(name, value, options)
          }
        },
      },
    },
  )

  const { data: { user } } = await supabase.auth.getUser()
  const { pathname } = request.nextUrl

  if (!user && pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  }

  if (!user && !PUBLIC_PATHS.some((p) => pathname.startsWith(p))) {
    const url = request.nextUrl.clone()
    url.pathname = '/sign-in'
    return NextResponse.redirect(url)
  }

  return response
}

export const config = {
  // /api/mcp is excluded deliberately: it authenticates with a bearer token
  // rather than a Supabase cookie, so the /api/ check above would reject every
  // MCP request before it reached the route. Excluding it here rather than
  // early-returning inside proxy() also skips a pointless auth.getUser() round
  // trip on every tool call.
  //
  // This moves ALL authentication for that route onto the route itself. The
  // "no bearer -> 401" test in app/api/mcp/__tests__/auth.test.ts is therefore
  // load-bearing, not a formality.
  //
  // `.well-known` is excluded so those paths 404 instead of redirecting to
  // /sign-in. An MCP client probes /.well-known/oauth-protected-resource before
  // it will talk to a server: a 404 means "this server does not do OAuth" and
  // it proceeds, but a 307 to an HTML sign-in page reads as "OAuth lives here",
  // and Claude Desktop then fails registration against a service that does not
  // exist — "Couldn't register with GTM in a box's sign-in service". Nothing
  // sensitive is served under this prefix; the exclusion only changes 307 to
  // 404. See __tests__/proxy.test.ts, which pins exactly what is exempt.
  matcher: [
    '/((?!api/mcp|\\.well-known|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg)$).*)',
  ],
}
