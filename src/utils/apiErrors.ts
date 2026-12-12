import type { NextApiResponse } from 'next'

/**
 * Stable failure categories for the data plane.
 *
 * These are part of the API contract: a client may branch on the status code and on
 * the `code` field without parsing a message. Messages are fixed strings: an upstream
 * body, a Redis error or an OAuth response is never echoed, because those can carry
 * account identifiers, keys or endpoints.
 */
export type ApiErrorCode =
  | 'authorization-required'
  | 'setup-incomplete'
  | 'storage-unavailable'
  | 'token-refresh-rejected'
  | 'upstream-unavailable'
  | 'method-not-allowed'
  | 'bad-request'
  | 'not-found'
  | 'password-required'
  | 'vault-forbidden'

export type ApiFailure = { status: number; code: ApiErrorCode; error: string }

const FAILURES: Record<ApiErrorCode, { status: number; error: string }> = {
  'authorization-required': { status: 403, error: 'No access token. Complete the site setup.' },
  'setup-incomplete': { status: 503, error: 'The server is not configured for OneDrive yet.' },
  'storage-unavailable': { status: 503, error: 'Token storage is unavailable. Check REDIS_URL and redeploy.' },
  'token-refresh-rejected': { status: 403, error: 'The stored grant was rejected. Complete the site setup again.' },
  'upstream-unavailable': { status: 502, error: 'Microsoft Graph did not answer. Try again shortly.' },
  'method-not-allowed': { status: 405, error: 'Method not allowed.' },
  'bad-request': { status: 400, error: 'Bad request.' },
  'not-found': { status: 404, error: 'Not found.' },
  'password-required': { status: 401, error: 'Password required.' },
  // Personal Vault is a protected area Microsoft does not expose to third-party apps, so a
  // listing never shows it and a direct request cannot be served either.
  'vault-forbidden': { status: 403, error: 'Personal Vault is not accessible through this site.' },
}

export function failure(code: ApiErrorCode): ApiFailure {
  const preset = FAILURES[code]
  return { status: preset.status, code, error: preset.error }
}

/** Every data-plane response, success or failure, is same-origin only and never cacheable. */
export function sendFailure(res: NextApiResponse, code: ApiErrorCode, status?: number) {
  const preset = failure(code)
  res.setHeader('Cache-Control', 'private, no-store')
  return res.status(status ?? preset.status).json({ error: preset.error, code: preset.code })
}

/**
 * Marker raised by the token store and the OAuth helper so the routes can answer with a
 * category instead of letting the exception escape into the framework's HTML error page.
 */
export class DataPlaneError extends Error {
  readonly code: ApiErrorCode
  constructor(code: ApiErrorCode) {
    super(FAILURES[code].error)
    this.name = 'DataPlaneError'
    this.code = code
  }
}

/**
 * Turn any thrown value into a category. Nothing from the original value is copied into
 * the response: no message, stack, config or credential can reach the client through it.
 */
export function classify(error: unknown): ApiErrorCode {
  if (error instanceof DataPlaneError) return error.code
  return 'upstream-unavailable'
}

/** Runs a route body; an unexpected throw becomes a JSON 502 rather than an HTML 500 page. */
export async function guardRoute(
  res: NextApiResponse,
  route: string,
  body: () => Promise<unknown>
): Promise<unknown> {
  try {
    return await body()
  } catch (error) {
    const code = classify(error)
    // Only the stable category and the route name are logged; never the error, the
    // request query, headers or any credential.
    console.error(`[api] ${route} failed: ${code}`)
    if (!res.headersSent) return sendFailure(res, code)
    return undefined
  }
}
