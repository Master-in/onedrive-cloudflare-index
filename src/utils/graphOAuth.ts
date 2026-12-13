// Server only. Never serialize tokens, client secrets, or Axios error objects into a response or a log.
import axios from 'axios'
import apiConfig from '../../config/api.config'
import siteConfig from '../../config/site.config'
import { DataPlaneError } from './apiErrors'
import { storeOdAuthTokens } from './odAuthTokenStore'

export type Tokens = { accessToken: string; accessTokenExpiry: number; refreshToken: string }

export async function requestTokens(grant: Record<string, string>): Promise<Tokens | null> {
  const secret = process.env.MS_CLIENT_SECRET
  // Missing app credentials are a deployment state, not a Microsoft fault: report it as setup,
  // so a route answers 503 instead of blaming Graph for an unconfigured runtime.
  if (!apiConfig.clientId || !secret) throw new DataPlaneError('setup-incomplete')
  const params = new URLSearchParams({ client_id: apiConfig.clientId, client_secret: secret, ...grant })
  try {
    const { data } = await axios.post(apiConfig.authApi, params, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    })
    const expiry = Number(data.expires_in)
    const refreshToken = data.refresh_token ?? grant.refresh_token
    if (
      !data.access_token ||
      typeof data.access_token !== 'string' ||
      !refreshToken ||
      typeof refreshToken !== 'string' ||
      !Number.isSafeInteger(expiry) ||
      expiry <= 0
    )
      return null
    return { accessToken: data.access_token, accessTokenExpiry: expiry, refreshToken }
  } catch (error: any) {
    if (error?.response?.data?.error === 'invalid_grant') return null
    throw new Error('Microsoft token request failed.')
  }
}

/** Validate the identity of the exact token pair the server received from Microsoft before writing either token. */
export async function storeOwnerTokens(tokens: Tokens): Promise<boolean> {
  const owner = typeof siteConfig.userPrincipalName === 'string' ? siteConfig.userPrincipalName.trim() : ''
  if (!owner) return false
  const { data } = await axios.get(apiConfig.driveApi.replace(/\/drive$/, ''), {
    headers: { Authorization: `Bearer ${tokens.accessToken}` },
    params: { $select: 'userPrincipalName' },
  })
  const identity = typeof data?.userPrincipalName === 'string' ? data.userPrincipalName.trim().toLowerCase() : ''
  if (!identity || identity !== owner.toLowerCase()) return false
  await storeOdAuthTokens(tokens)
  return true
}
