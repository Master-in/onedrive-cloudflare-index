/**
 * Browser-side helpers for the setup wizard.
 *
 * Nothing here stores, logs or echoes a token, a client secret or an authorisation
 * code: the wizard only forwards the address the browser was redirected to, and the
 * server (/api/oauth) performs the code exchange and the owner check.
 */
export const OAUTH_ENDPOINT = '/api/oauth'

export type CallbackProblem = 'malformed' | 'origin' | 'code' | 'state'

export type CallbackCheck = { ok: true } | { ok: false; problem: CallbackProblem; message: string }

const CALLBACK_MESSAGE: Record<CallbackProblem, string> = {
  malformed: 'Paste the complete address your browser was redirected to.',
  origin: 'That address is not this site. Copy the address from the redirect, including the query string.',
  code: 'That address has no authorisation code. Finish signing in with Microsoft first.',
  state: 'That address has no state value. Start again from step 2 so the flow cookie is fresh.',
}

/**
 * Compare a pasted redirect against the deployment's redirect URI. This is a fast
 * client-side hint only; the server repeats every check and is the authority.
 */
export function checkCallbackUrl(raw: string, redirectUri: string): CallbackCheck {
  if (typeof raw !== 'string' || !raw.trim())
    return { ok: false, problem: 'malformed', message: CALLBACK_MESSAGE.malformed }
  let callback: URL
  let expected: URL
  try {
    callback = new URL(raw.trim())
    expected = new URL(redirectUri)
  } catch {
    return { ok: false, problem: 'malformed', message: CALLBACK_MESSAGE.malformed }
  }
  if (
    callback.origin !== expected.origin ||
    callback.pathname !== expected.pathname ||
    callback.username ||
    callback.password
  ) {
    return { ok: false, problem: 'origin', message: CALLBACK_MESSAGE.origin }
  }
  if (!callback.searchParams.get('code')) return { ok: false, problem: 'code', message: CALLBACK_MESSAGE.code }
  if (!callback.searchParams.get('state')) return { ok: false, problem: 'state', message: CALLBACK_MESSAGE.state }
  return { ok: true }
}

export type OAuthOutcome = { ok: boolean; message: string | null; status: number }

/** Maps the setup endpoint's status codes onto something a first-time installer can act on. */
export function describeOAuthStatus(status: number): OAuthOutcome {
  if (status === 200 || status === 204) return { ok: true, message: null, status }
  if (status === 400)
    return {
      ok: false,
      status,
      message: 'That authorisation was rejected or has expired. Start again from step 2.',
    }
  if (status === 403)
    return {
      ok: false,
      status,
      message: 'This account is not the configured owner. Sign in with the owner account.',
    }
  if (status === 503)
    return {
      ok: false,
      status,
      message:
        'Setup is not configured on the server yet. Set NEXT_PUBLIC_MS_CLIENT_ID, MS_CLIENT_SECRET and NEXT_PUBLIC_USER_PRINCIPLE_NAME, then redeploy.',
    }
  return { ok: false, status, message: 'Microsoft sign-in failed. Try again.' }
}

/**
 * Hand the callback address to the same endpoint that started the flow, so the
 * state/PKCE cookie issued by its GET is present. The body carries an address, never
 * a token or a code that this module stores.
 */
export async function submitRedirectUrl(redirectUrl: string, fetchImpl?: typeof fetch): Promise<OAuthOutcome> {
  const doFetch = fetchImpl ?? globalThis.fetch
  if (typeof doFetch !== 'function') return { ok: false, status: 0, message: 'This browser cannot reach the server.' }
  try {
    const response = await doFetch(OAUTH_ENDPOINT, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ redirectUrl }),
    })
    // A 503 body now names the missing variable(s); surface that instead of the generic sentence.
    if (response.status === 503) {
      // A Response always has json(), but a test double may not; and a body that is not JSON must not
      // turn a 503 into a transport failure.
      const detail = typeof response.json === 'function' ? await response.json().catch(() => null) : null
      const message =
        typeof detail?.error === 'string' && detail.error ? detail.error : describeOAuthStatus(503).message
      return { ok: false, status: 503, message }
    }
    return describeOAuthStatus(response.status)
  } catch {
    return { ok: false, status: 0, message: 'Could not reach the server. Check the deployment and try again.' }
  }
}
