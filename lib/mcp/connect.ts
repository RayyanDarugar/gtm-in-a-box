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
