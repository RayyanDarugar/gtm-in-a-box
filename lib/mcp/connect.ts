/**
 * The command a founder pastes to connect their Claude session.
 *
 * Pure, and tested, because a wrong command is the single most likely thing to
 * make onboarding fail in a way nobody can diagnose — the token would be
 * valid, the server up, and the connection still absent.
 */
export const MCP_PATH = '/api/mcp'

/** Trailing slashes are the usual paste artefact; a doubled slash in the URL
 *  would 404 against a route that matches exactly. */
export function mcpEndpoint(baseUrl: string): string {
  return `${baseUrl.trim().replace(/\/+$/, '')}${MCP_PATH}`
}

export function connectCommand(baseUrl: string, token: string): string {
  return (
    `claude mcp add --transport http gtm "${mcpEndpoint(baseUrl)}" ` +
    `--header "Authorization: Bearer ${token}"`
  )
}

/**
 * The query parameter carrying a token for clients that cannot send a header.
 *
 * Claude Desktop's custom connector takes a URL and nothing else — no header
 * field — and this server speaks bearer tokens rather than OAuth, so the
 * credential has to ride in the URL or that client cannot connect at all.
 *
 * The cost is real and is why the header remains the documented path: a URL is
 * logged by every hop that sees it. Treat a connector URL as the secret it is,
 * and revoke the token at /account rather than trying to scrub it.
 */
export const TOKEN_PARAM = 'token'

/** The URL pasted into Claude Desktop's custom connector. */
export function connectUrl(baseUrl: string, token: string): string {
  return `${mcpEndpoint(baseUrl)}?${TOKEN_PARAM}=${encodeURIComponent(token)}`
}

/**
 * The inverse, for the route: a bearer string built from `?token=`, or null.
 *
 * Returns the same shape `resolveIdentity` expects from the header, so there is
 * one credential format inside the server no matter how it arrived.
 */
export function bearerFromUrl(url: string): string | null {
  let token: string | null
  try {
    token = new URL(url).searchParams.get(TOKEN_PARAM)
  } catch {
    return null
  }
  const trimmed = token?.trim()
  return trimmed ? `Bearer ${trimmed}` : null
}
