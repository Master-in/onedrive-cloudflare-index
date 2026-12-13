import { createHash, randomBytes } from 'crypto'
import type { NextApiRequest, NextApiResponse } from 'next'
import apiConfig from '../../../config/api.config'
import { sendFailure } from '../../utils/apiErrors'
import { requestTokens, storeOwnerTokens } from '../../utils/graphOAuth'

const cookieName = 'od-oauth-flow'

/**
 * Always Secure, and built per request rather than once at import time.
 *
 * The value is the PKCE verifier for one authorization attempt, so the attribute is not negotiable.
 * The redirect URI is a third-party app-registration value and is routinely http://localhost while
 * developing; letting it decide this would let a configuration mistake strip protection from a
 * credential-bearing cookie on the HTTPS site that actually serves it. Browsers already exempt
 * loopback: 'The https: requirements are ignored when the Secure attribute is set by localhost'
 * (MDN, Set-Cookie), so a local http preview still receives the cookie.
 *
 * Issuing and clearing use the same attribute set, so the deletion always targets the cookie that
 * was written.
 */
function flowCookie(value: string, maxAge: number): string {
  return `${cookieName}=${value}; Max-Age=${maxAge}; Path=/api/oauth; HttpOnly; SameSite=Strict; Secure`
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (!apiConfig.clientId || !process.env.MS_CLIENT_SECRET || !process.env.NEXT_PUBLIC_USER_PRINCIPLE_NAME) {
    return sendFailure(res, 'setup-incomplete')
  }
  if (req.method === 'GET') {
    const state = randomBytes(24).toString('hex')
    const verifier = randomBytes(32).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    res.setHeader('Set-Cookie', flowCookie(`${state}.${verifier}`, 600))
    const url = new URL(apiConfig.authApi.replace(/\/token$/, '/authorize'))
    url.search = new URLSearchParams({
      client_id: apiConfig.clientId,
      redirect_uri: apiConfig.redirectUri,
      response_type: 'code',
      response_mode: 'query',
      scope: apiConfig.scope,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    }).toString()
    return res.redirect(302, url.toString())
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    return res.status(405).end()
  }
  res.setHeader('Set-Cookie', flowCookie('', 0))
  const [state, verifier] = (req.cookies[cookieName] || '').split('.')
  if (!state || !verifier || typeof req.body?.redirectUrl !== 'string') return res.status(400).end()
  try {
    const callback = new URL(req.body.redirectUrl)
    const expected = new URL(apiConfig.redirectUri)
    if (
      callback.origin !== expected.origin ||
      callback.pathname !== expected.pathname ||
      callback.username ||
      callback.password ||
      callback.searchParams.get('state') !== state ||
      !callback.searchParams.get('code')
    )
      return res.status(400).end()
    const tokens = await requestTokens({
      grant_type: 'authorization_code',
      code: callback.searchParams.get('code')!,
      redirect_uri: apiConfig.redirectUri,
      code_verifier: verifier,
    })
    if (!tokens) return res.status(400).end()
    if (!(await storeOwnerTokens(tokens))) return res.status(403).end()
    return res.status(204).end()
  } catch {
    return res.status(400).json({ error: 'Could not complete setup. Check the app, owner and storage settings.' })
  }
}
